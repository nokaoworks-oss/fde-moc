"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Minus,
  Lock,
  Plus,
  Trash2,
  AlertTriangle,
  Users,
  Layers,
  Globe,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MultiSelect, SelectOne } from "@/components/ui/pickers";
import { IssueButton } from "@/components/issue-button";
import { SCREENS, can, type Capability } from "@/lib/accounts/capabilities";
import { ConditionEditor } from "@/components/condition-editor";
import type { ConditionDef } from "@/lib/ontology/schema";
import type { Group, Grant, Scope, Subject } from "@/lib/accounts/scope";
import type { Member, Role } from "@/lib/accounts/roles";
import { generateId } from "@/lib/utils";

/**
 * アクセス管理。
 *
 * 3 段になっている。
 *   1. 役割（管理者 / 一般）ごとに開ける画面 —— **コードにあり、画面からは変えられない**
 *   2. 業務 —— 触れてよいデータのまとまり（オブジェクト型・業務アプリ・データ来歴ファイル）
 *   3. 付与 —— 所属 or 個人に、画面と業務を結ぶ
 *
 * 1 を画面から変えられるようにしないのは、作業空間の人が自分の見える範囲を
 * 広げられてしまうため（規約: 入ってよいかを判定するものを、入る側が書き換えられてはいけない）。
 * 2・3 は **管理者だけ** が触れる（関門は `api-gate.ts`）。
 *
 * 画面は「配ったもの」しか映さない。配り忘れ・消えた型への参照・業務アプリ越しの
 * 漏れは見ているだけでは気づけないので、点検結果を上に出す。
 */

type Warnings = {
  dangling: { scope: string; kind: "object" | "dashboard" | "lineage"; ref: string }[];
  unassigned: string[];
  leaks: { scope: string; dashboard: string; objects: string[] }[];
  /** 公開したまま、指しているアプリが消えたもの。リンクは生きている。 */
  stalePublications: string[];
  /** IdP から届いているが、どの所属にも対応していないグループ名。 */
  unmappedIdpGroups: string[];
};

type Data = {
  groups: Group[];
  scopes: Scope[];
  grants: Grant[];
  members: Member[];
  memberGroups: Record<string, string[]>;
  objects: { type: string; label: string; attributes: { name: string; label: string }[] }[];
  dashboards: { id: string; label: string }[];
  lineageViews: { id: string; label: string; nodes: number }[];
  grantable: Capability[];
  published: { key: string; dashboardId: string; note: string; createdAt: string; snapshotAt: string }[];
  publicDir: string;
  /** この作業空間が公開を受け持つか（FDEMOC_PUBLIC_TENANT）。 */
  publicEnabled: boolean;
  warnings: Warnings;
};

/** 公開する前に人に見せるもの（実データで数えたもの）。 */
type Preview = {
  title: string;
  /** 絞り込みの選択肢は実在値の一覧 ―― 氏名に付いていれば、それ自体が名簿になる。 */
  params: { label: string; count: number; sample: string[] }[];
  tiles: {
    title: string;
    viz: string;
    object: string;
    publishable: boolean;
    reason: string | null;
    risk: { groups: number; smallest: number; singletons: number } | null;
  }[];
};

const CAP_LABEL: Record<string, string> = {
  "ontology:read": "オントロジー・業務アプリを見る",
  "ontology:edit": "型・属性・関係を変える",
  "data:enter": "登録アプリからデータを入力する",
  analysis: "分析ボード",
  issues: "issue管理",
  "data:raw": "取り込み・加工（raw）",
  ops: "版と運用（ブランチ・CI・バックアップ）",
};

const sameSubject = (a: Subject, b: Subject) => a.kind === b.kind && a.id === b.id;

export function AccessView({ role }: { role: Role }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  // いま開いている 1 件（業務・所属・人）。既定は「何も開いていない」
  const [openScope, setOpenScope] = useState("");
  const [openGroup, setOpenGroup] = useState("");
  const [openMember, setOpenMember] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/access");
    if (!res.ok) {
      setError("所属と業務を読み込めませんでした（管理者だけが開けます）");
      return;
    }
    setD(await res.json());
  }, []);
  useEffect(() => {
    void (async () => {
      if (role === "admin") await load();
    })();
  }, [role, load]);

  async function send(method: "PUT" | "DELETE", body: unknown) {
    setError("");
    const res = await fetch("/api/access", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "保存できませんでした");
      return;
    }
    await load();
  }

  const grantFor = (s: Subject): Grant =>
    d?.grants.find((g) => sameSubject(g.subject, s)) ?? {
      subject: s,
      capabilities: [],
      scopes: [],
    };

  const toggle = <T,>(xs: readonly T[], x: T): T[] =>
    xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];

  // **開いた時点では何も展開しない。** 業務・所属・人を全部広げると、
  // 件数が増えるほど「直したい 1 件」に辿り着くまで縦に流れる。
  // 選んだ 1 件だけを開き、総数は選ぶところに出す（たたむと見えなくなるので）。
  const scope = d?.scopes.find((x) => x.id === openScope);
  const group = d?.groups.find((x) => x.id === openGroup);
  const member = d?.members.find((x) => x.userId === openMember);

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">アクセス管理</h1>
        <IssueButton target="アクセス管理" />
      </div>

      <section className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">配っていないものは見えない</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          一般ユーザーが開けるのは、所属か本人に<strong>配ったぶんだけ</strong>です。
          配っていなければ何も開けません。付け忘れが「見えるべき人に見えない」として現れるようにしてあります
          ―― 既定を通す側にすると、付け忘れが権限の穴として静かに残ります。
          誰を管理者にするかは
          <Link href="/accounts" className="mx-1 underline underline-offset-2">
            アカウント管理
          </Link>
          で決めます。
        </p>
        <p className="text-xs text-muted-foreground">
          列を絞りたいときは、ここで絞るのではなく
          <strong>パイプラインで必要な列だけのオブジェクト型を作り、その型を配ります</strong>。
          関門が全経路で効いているかは目視できませんが、どの型を配ったかはこの画面で見えます。
        </p>
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {role !== "admin" ? (
        <p className="text-sm text-muted-foreground">
          所属と業務の設定は管理者だけが開けます。
        </p>
      ) : (
        d && (
          <>
            <WarningPanel d={d} />

            <PublishPanel d={d} send={send} />

            {/* ── 業務 ───────────────────────────── */}
            <section className="space-y-3 rounded-lg border bg-card p-4">
              <div className="flex items-center gap-2">
                <Layers className="size-4 text-primary" />
                <h2 className="text-sm font-semibold">業務</h2>
                <span className="text-xs text-muted-foreground">
                  触れてよいデータのまとまり。リポジトリのフォルダとは別物で、フォルダを動かしても権限は変わりません
                </span>
              </div>
              <SelectOne
                label="開く業務"
                value={openScope}
                options={d.scopes.map((x) => ({ value: x.id, label: x.label }))}
                onChange={setOpenScope}
              />
              {[scope].filter((x) => x !== undefined).map((s) => (
                <div key={s.id} className="space-y-2 rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <NameInput
                      value={s.label}
                      onSave={(label) => void send("PUT", { kind: "scope", ...s, label })}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void send("DELETE", { kind: "scope", id: s.id })}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                  <Picker
                    label="読めるオブジェクト型"
                    options={d.objects.map((o) => [o.type, o.label] as const)}
                    selected={s.objects}
                    onToggle={(v) =>
                      void send("PUT", { kind: "scope", ...s, objects: toggle(s.objects, v) })
                    }
                  />
                  <Picker
                    label="開ける業務アプリ"
                    options={d.dashboards.map((x) => [x.id, x.label] as const)}
                    selected={s.dashboards}
                    onToggle={(v) =>
                      void send("PUT", { kind: "scope", ...s, dashboards: toggle(s.dashboards, v) })
                    }
                  />
                  <Picker
                    label="見られるデータ来歴ファイル"
                    options={d.lineageViews.map(
                      (x) => [x.id, `${x.label}（${x.nodes}）`] as const,
                    )}
                    selected={s.lineageViews ?? []}
                    onToggle={(v) =>
                      void send("PUT", {
                        kind: "scope",
                        ...s,
                        lineageViews: toggle(s.lineageViews ?? [], v),
                      })
                    }
                  />
                  {s.objects.length > 0 && (
                    <div className="space-y-2 border-t pt-2">
                      <p className="text-xs text-muted-foreground">
                        見えてよい行（書かなければ全行）
                      </p>
                      {s.objects.map((t) => {
                        const def = d.objects.find((o) => o.type === t);
                        return (
                          <div key={t} className="rounded border bg-muted/30 p-2">
                            <p className="mb-1 text-xs font-medium">{def?.label ?? t}</p>
                            <ConditionEditor
                              conditions={(s.rows?.[t] ?? []) as ConditionDef[]}
                              fields={def?.attributes ?? []}
                              addLabel="＋ 行を絞る条件を足す"
                              emptyHint="条件なし＝この業務では全行が見えます"
                              onChange={(next) =>
                                void send("PUT", {
                                  kind: "scope",
                                  ...s,
                                  rows: { ...(s.rows ?? {}), [t]: next },
                                })
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
              <AddRow
                placeholder="業務の名前（申請受付・訪問記録・支給管理…）"
                onAdd={(label) =>
                  void send("PUT", {
                    kind: "scope",
                    id: generateId("sc_", 6),
                    label,
                    objects: [],
                    dashboards: [],
                    lineageViews: [],
                  })
                }
              />
            </section>

            {/* ── 所属 ───────────────────────────── */}
            <section className="space-y-3 rounded-lg border bg-card p-4">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-primary" />
                <h2 className="text-sm font-semibold">所属と、その所属に配るもの</h2>
              </div>
              <SelectOne
                label="開く所属"
                value={openGroup}
                options={d.groups.map((x) => ({
                  value: x.id,
                  label: `${x.label}（${Object.values(d.memberGroups).filter((v) => v.includes(x.id)).length} 人）`,
                }))}
                onChange={setOpenGroup}
              />
              {[group].filter((x) => x !== undefined).map((g) => {
                const grant = grantFor({ kind: "group", id: g.id });
                return (
                  <div key={g.id} className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center gap-2">
                      <NameInput
                        value={g.label}
                        onSave={(label) => void send("PUT", { kind: "group", id: g.id, label })}
                      />
                      <span className="text-xs text-muted-foreground">
                        {Object.values(d.memberGroups).filter((v) => v.includes(g.id)).length} 人
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void send("DELETE", { kind: "group", id: g.id })}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                    <IdpKeysInput
                      value={g.idpKeys ?? []}
                      onSave={(idpKeys) =>
                        void send("PUT", { kind: "group", id: g.id, label: g.label, idpKeys })
                      }
                    />
                    <GrantEditor
                      d={d}
                      grant={grant}
                      onChange={(next) => void send("PUT", { kind: "grant", ...next })}
                    />
                  </div>
                );
              })}
              <AddRow
                placeholder="所属の名前（市 福祉課・地域支え合いセンター…）"
                onAdd={(label) =>
                  void send("PUT", { kind: "group", id: generateId("gr_", 6), label })
                }
              />
            </section>

            {/* ── 人 ─────────────────────────────── */}
            <section className="space-y-3 rounded-lg border bg-card p-4">
              <h2 className="text-sm font-semibold">人ごとの所属と、例外の付与</h2>
              {d.members.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  名簿がまだ空です（単体インストールでは名簿を使いません）。
                </p>
              )}
              <SelectOne
                label="開く人"
                value={openMember}
                options={d.members.map((x) => ({
                  value: x.userId,
                  label: `${x.displayName || x.email || x.userId}${x.role === "admin" ? "（管理者）" : ""}`,
                }))}
                onChange={setOpenMember}
              />
              {[member].filter((x) => x !== undefined).map((m) => (
                <div key={m.userId} className="space-y-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm">{m.displayName || m.email || m.userId}</span>
                    {m.displayName && (
                      <span className="text-xs text-muted-foreground">{m.email}</span>
                    )}
                    <Badge variant={m.role === "admin" ? "default" : "secondary"}>
                      {m.role === "admin" ? "管理者" : "一般ユーザー"}
                    </Badge>
                    {m.role === "admin" && (
                      <span className="text-xs text-muted-foreground">
                        管理者は素通しなので、付与は使いません
                      </span>
                    )}
                  </div>
                  {m.role !== "admin" && (
                    <>
                      <Picker
                        label="所属"
                        options={d.groups.map((g) => [g.id, g.label] as const)}
                        selected={d.memberGroups[m.userId] ?? []}
                        onToggle={(v) =>
                          void send("PUT", {
                            kind: "memberGroups",
                            userId: m.userId,
                            groupIds: toggle(d.memberGroups[m.userId] ?? [], v),
                          })
                        }
                      />
                      <GrantEditor
                        d={d}
                        grant={grantFor({ kind: "user", id: m.userId })}
                        onChange={(next) => void send("PUT", { kind: "grant", ...next })}
                        lead="この人だけに足す（所属ぶんとの足し算になります）"
                      />
                    </>
                  )}
                </div>
              ))}
            </section>
          </>
        )
      )}

      {/* ── 役割ごとの画面（コードにあり、変えられない） ── */}
      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="text-sm font-semibold">役割ごとに開ける画面（変更不可）</h2>
        <p className="text-xs text-muted-foreground">
          管理者はすべて、一般ユーザーは<strong>付与されたぶんだけ</strong>です。下の「一般ユーザー」の列は
          付与できる上限を示します。
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-96 text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">画面</th>
                <th className="w-28 py-1.5 font-medium">管理者</th>
                <th className="w-40 py-1.5 font-medium">一般ユーザー</th>
              </tr>
            </thead>
            <tbody>
              {SCREENS.map((s) => (
                <tr key={s.href} className="border-b last:border-0">
                  <td className="py-1.5 pr-3">
                    <Link href={s.href} className="underline-offset-2 hover:underline">
                      {s.label}
                    </Link>
                  </td>
                  <td className="py-1.5">
                    {can("admin", s.cap) ? (
                      <Check className="size-4 text-primary" />
                    ) : (
                      <Minus className="size-4 text-muted-foreground/50" />
                    )}
                  </td>
                  <td className="py-1.5 text-xs">
                    {s.cap === "admin:members" ? (
                      <span className="text-muted-foreground">付与できません（管理者のみ）</span>
                    ) : (
                      <span className="text-muted-foreground">付与すれば開ける</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          あなたはいま
          <Badge variant={role === "admin" ? "default" : "secondary"} className="mx-1">
            {role === "admin" ? "管理者" : "一般ユーザー"}
          </Badge>
          です。
        </p>
      </section>
    </div>
  );
}

/**
 * 一般公開。**アカウントを持たない人が開ける**ので、ほかの節とは別物として扱う。
 *
 * 公開する前に、実データで数えた「何が出るか」を必ず見せる。
 * 公開は止められるが、**見られたものは戻せない**。
 */
function PublishPanel({
  d,
  send,
}: {
  d: Data;
  send: (method: "PUT" | "DELETE", body: unknown) => Promise<void>;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [note, setNote] = useState("");

  async function open(id: string) {
    setTarget(id);
    setPreview(null);
    setNote("");
    const res = await fetch(`/api/access?preview=${encodeURIComponent(id)}`);
    if (res.ok) setPreview(await res.json());
  }

  const base = typeof window === "undefined" ? "" : window.location.origin;
  const publishable = preview?.tiles.filter((t) => t.publishable) ?? [];
  const risky = publishable.filter((t) => t.risk && t.risk.singletons > 0);

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2">
        <Globe className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">一般公開（アカウントを持たない人に見せる）</h2>
      </div>
      <p className="text-xs text-muted-foreground leading-relaxed">
        業務アプリを、ログインなしで開けるリンクにします。<strong>集計だけ</strong>が出ます
        ―― 行をそのまま出す一覧と入力欄は公開しません。リンクは推測できない鍵付きで、
        一覧も作らず検索エンジンにも載せません。
        <strong>公開は止められますが、見られたものは戻せません。</strong>
      </p>
      {!d.publicEnabled && (
        <p className="rounded border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
          この作業空間は公開を受け持っていません（<code>FDEMOC_PUBLIC_TENANT</code>）。
          公開してもリンクを開けません。
        </p>
      )}

      {/* 公開すると静的 HTML も書き出す。別サーバに配る人にだけ要る情報なので、
          公開しているものが 1 つでもあるときだけ出す */}
      {d.published.length > 0 && (
        <p className="text-xs text-muted-foreground">
          公開した内容は <code className="rounded bg-muted px-1">{d.publicDir}</code>{" "}
          に 1 枚の HTML として書き出しています（JS も外部ファイルも無し）。このフォルダを
          別サーバや静的ホスティングに配ると、公開側にはアプリも DB も要りません。
        </p>
      )}

      {d.published.map((p) => {
        const app = d.dashboards.find((x) => x.id === p.dashboardId);
        return (
          <div key={p.key} className="space-y-1.5 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>公開中</Badge>
              <span className="text-sm font-medium">{app?.label ?? p.dashboardId}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void send("DELETE", { kind: "publish", dashboardId: p.dashboardId })}
              >
                公開を止める
              </Button>
            </div>
            {p.note && <p className="text-xs text-muted-foreground">{p.note}</p>}
            {/* いつの写しを配っているか。公開ページは開くたびに計算し直さないので、
                これを出さないと「古い数字が出ている」に誰も気づけない */}
            <p className="text-xs text-muted-foreground">
              {p.snapshotAt
                ? `${new Date(p.snapshotAt).toLocaleString("ja-JP")} 時点の内容を配っています。以降のデータの変化は反映されません。`
                : "写しがありません（公開し直すと作られます）。"}
            </p>
            <p className="break-all rounded bg-muted px-2 py-1 font-mono text-[11px]">
              {base}/d/{p.key}
            </p>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-40 shrink-0 text-xs text-muted-foreground">公開する・内容を更新する</span>
        {d.dashboards
          .map((x) => (
            <button
              key={x.id}
              onClick={() => void open(x.id)}
              className={
                "rounded-full border px-2.5 py-0.5 text-xs transition-colors " +
                (target === x.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "hover:bg-accent")
              }
            >
              {x.label}
            </button>
          ))}
      </div>

      {target && (
        <div className="space-y-2 rounded-md border border-primary/40 p-3">
          {!preview ? (
            <p className="text-xs text-muted-foreground">数えています…</p>
          ) : (
            <>
              <p className="text-xs font-medium">
                公開すると、この内容が誰でも見られます（この時点の写しが固定されます）
              </p>
              <ul className="space-y-1 text-xs">
                {preview.tiles.map((t, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-1.5">
                    {t.publishable ? (
                      <Badge variant="secondary">出る</Badge>
                    ) : (
                      <Badge variant="outline">出ない</Badge>
                    )}
                    <span>{t.title}</span>
                    {t.reason && <span className="text-muted-foreground">（{t.reason}）</span>}
                    {t.publishable && t.risk && (
                      <span
                        className={
                          t.risk.singletons > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                        }
                      >
                        {t.risk.groups} 区分・最小 {t.risk.smallest} 件
                        {t.risk.singletons > 0 && `（1 件のまとまりが ${t.risk.singletons} 個）`}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {preview.params.length > 0 && (
                <div className="space-y-1 rounded border border-amber-500/40 bg-amber-500/5 p-2">
                  <p className="text-xs font-medium">
                    絞り込みの選択肢も、そのまま誰でも見られます
                  </p>
                  {preview.params.map((p, i) => (
                    <p key={i} className="text-xs">
                      「{p.label}」{p.count} 件：{p.sample.join("・")}
                      {p.count > p.sample.length && " …"}
                    </p>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    ここに氏名や住所のような値が並んでいたら、公開しないでください。
                    選択肢は実在する値をそのまま並べます。
                  </p>
                </div>
              )}
              {risky.length > 0 && (
                <p className="rounded border border-amber-500/40 bg-amber-500/5 p-2 text-xs leading-relaxed">
                  <strong>1 件だけのまとまりがあります。</strong>
                  その 1 件が誰か分かる場合があります（伏せてはいません ―― 死者数のように
                  小さくても公表すべき数があるので、機械では決められません）。
                  公表してよい数かどうかを確かめてください。
                </p>
              )}
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="但し書き（例: 2026年12月11日 17時時点の集計）"
                className="h-8 text-sm"
              />
              <Button
                size="sm"
                onClick={async () => {
                  await send("PUT", {
                    kind: "publish",
                    dashboardId: target,
                    note,
                    seenTiles: publishable.length,
                  });
                  setTarget(null);
                }}
              >
                {d.published.some((p) => p.dashboardId === target)
                  ? `${publishable.length} 件のウィジェットで公開内容を更新する`
                  : `${publishable.length} 件のウィジェットを公開する`}
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** 配ったものだけを見ていると気づけないことを、上に出す。 */
function WarningPanel({ d }: { d: Data }) {
  const { dangling, unassigned, leaks, stalePublications, unmappedIdpGroups } = d.warnings;
  if (
    !dangling.length &&
    !unassigned.length &&
    !leaks.length &&
    !stalePublications.length &&
    !unmappedIdpGroups.length
  )
    return null;
  const scopeLabel = (id: string) => d.scopes.find((s) => s.id === id)?.label ?? id;
  const objLabel = (t: string) => d.objects.find((o) => o.type === t)?.label ?? t;
  return (
    <section className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
        点検
      </div>
      {stalePublications.map((id) => (
        <p key={id} className="text-xs leading-relaxed">
          <strong>一般公開しているアプリ「{id}」が、もう存在しません。</strong>
          配ったリンクは生きたままです。同じ機械キーでアプリを作り直すと、
          誰も公開を承認していない中身がそのリンクから出ます。公開を止めてください。
        </p>
      ))}
      {unmappedIdpGroups.length > 0 && (
        <p className="text-xs leading-relaxed">
          <strong>
            IdP から届いているのに、どの所属にも対応していないグループがあります:{" "}
            {unmappedIdpGroups.join("、")}
          </strong>
          。その部署の人は所属が付かないので何も開けません。対応する所属の「IdP
          での呼ばれ方」に、この文字列をそのまま足してください。
        </p>
      )}
      <ul className="space-y-1 text-xs">
        {unassigned.map((t) => (
          <li key={`u-${t}`}>
            <strong>{objLabel(t)}</strong>{" "}
            はどの業務にも入っていないので、管理者以外の誰にも見えません。
          </li>
        ))}
        {dangling.map((x, i) => (
          <li key={`d-${i}`}>
            業務「{scopeLabel(x.scope)}」が、もう無い
            {x.kind === "object"
              ? "オブジェクト型"
              : x.kind === "dashboard"
                ? "業務アプリ"
                : "データ来歴ファイル"}
            「{x.ref}」を指しています。
          </li>
        ))}
        {leaks.map((x, i) => (
          <li key={`l-${i}`}>
            業務「{scopeLabel(x.scope)}」の業務アプリは{" "}
            <strong>{x.objects.map(objLabel).join("、")}</strong>{" "}
            の行を出しますが、その型はこの業務に入っていません。業務アプリはアプリ単位で配るので、
            アプリ越しには見えます（件数だけ見せたいときの作りですが、表ウィジェットは行をそのまま出します）。
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 名前の書き換え。**打つたびに保存しない。**
 * 1 文字ごとに送ると、送った結果で一覧を読み直すので、打った文字が戻される。
 */
function NameInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  // 入力の値は DOM に持たせる（key で保存後の値に合わせ直す）。
  // React 側に持つと、保存のたびの読み直しと打鍵が追い越し合う
  return (
    <Input
      key={value}
      defaultValue={value}
      onBlur={(e) => {
        const next = e.target.value.trim();
        if (next && next !== value) onSave(next);
        else e.target.value = value;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="h-8 max-w-xs text-sm"
    />
  );
}

/**
 * 所属が IdP で何と呼ばれているか。**1 つでも書くと、その所属は IdP が決める。**
 *
 * 複数書けるのは、Entra ID がグループの id（GUID）を送り、Google Workspace が
 * 表示名を送る、というように出どころで形が違うため。
 */
function IdpKeysInput({
  value,
  onSave,
}: {
  value: string[];
  onSave: (v: string[]) => void;
}) {
  const joined = value.join(", ");
  return (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">
        IdP での呼ばれ方（カンマ区切り。書くと、この所属はログインのたびに IdP で貼り替わります）
      </span>
      <Input
        key={joined}
        defaultValue={joined}
        placeholder="市役所-税務課, 11111111-2222-3333-4444-555555555555"
        onBlur={(e) => {
          const next = e.target.value
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
          if (next.join(", ") !== joined) onSave(next);
          else e.target.value = joined;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="h-8 text-sm"
      />
    </label>
  );
}

function GrantEditor({
  d,
  grant,
  onChange,
  lead,
}: {
  d: Data;
  grant: Grant;
  onChange: (g: Grant) => void;
  lead?: string;
}) {
  const toggle = <T,>(xs: readonly T[], x: T): T[] =>
    xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
  return (
    <div className="space-y-1.5">
      {lead && <p className="text-[10px] text-muted-foreground">{lead}</p>}
      <Picker
        label="開ける画面"
        options={d.grantable.map((c) => [c, CAP_LABEL[c] ?? c] as const)}
        selected={grant.capabilities}
        onToggle={(v) =>
          onChange({ ...grant, capabilities: toggle(grant.capabilities, v) as Capability[] })
        }
      />
      <Picker
        label="業務"
        options={d.scopes.map((s) => [s.id, s.label] as const)}
        selected={grant.scopes}
        onToggle={(v) => onChange({ ...grant, scopes: toggle(grant.scopes, v) })}
      />
    </div>
  );
}

/**
 * 複数選ぶところ。**チップを全部並べない** ―― 型が 50 個ある作業空間では、
 * 業務 1 つのカードが型 50 個ぶんの札で埋まる（業務の数だけ繰り返される）。
 * 共通部品のチェック付きドロップダウンに寄せ、たたんだときは
 * 「選んだものの名前」と「何件中いくつか」だけを出す。
 *
 * 呼び出し側は 1 つずつの切り替えで保存しているので、ここで差分に戻す。
 */
function Picker({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: readonly (readonly [string, string])[];
  selected: readonly string[];
  onToggle: (value: string) => void;
}) {
  return (
    <MultiSelect
      label={label}
      options={options.map(([value, text]) => ({ value, label: text }))}
      value={[...selected]}
      onChange={(next) => {
        // 1 回の操作で変わるのは 1 つ。増えた側・減った側のどちらかを拾う
        const added = next.find((v) => !selected.includes(v));
        const removed = selected.find((v) => !next.includes(v));
        const changed = added ?? removed;
        if (changed !== undefined) onToggle(changed);
      }}
      emptyLabel={options.length === 0 ? "（まだありません）" : "（配っていません）"}
    />
  );
}

function AddRow({ placeholder, onAdd }: { placeholder: string; onAdd: (label: string) => void }) {
  const [v, setV] = useState("");
  return (
    <div className="flex items-center gap-2">
      <Input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={placeholder}
        className="h-8 max-w-sm text-sm"
      />
      <Button
        size="sm"
        variant="outline"
        disabled={!v.trim()}
        onClick={() => {
          onAdd(v.trim());
          setV("");
        }}
      >
        <Plus className="size-3.5" />
        追加
      </Button>
    </div>
  );
}
