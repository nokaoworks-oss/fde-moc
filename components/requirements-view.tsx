"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, ArrowRight, CircleDot, Info, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StyledSelect } from "@/components/ui/styled-select";
import type { AttributeType } from "@/lib/ontology/schema";

/**
 * 要件マップ（ヒアリングで描いた図）から、型・属性・課題の下書きを作り、
 * **人が確認してから**定義に書き込む画面。
 *
 * 確認の一手間を省かないのが肝。マップのノードは人が話した言葉で、AI が生成した
 * ものも混ざる。素通しにすると、誰も検証していない文字列が実装の唯一の真実になる。
 * その代わり、確認は 1 画面で終わるようにして打合せの速さに付いていけるようにする。
 */

const TYPES: [AttributeType, string][] = [
  ["string", "文字"],
  ["number", "数値"],
  ["date", "日付"],
  ["boolean", "はい/いいえ"],
  ["enum", "選択肢"],
];

type Attr = {
  nodeId: string;
  name: string;
  label: string;
  type: AttributeType;
  description?: string;
  existing: boolean;
  include: boolean;
};
type LinkRow = {
  relationId: string;
  name: string;
  label: string;
  to: string;
  cardinality: "one" | "many";
  include: boolean;
};
type Obj = {
  nodeId: string;
  type: string;
  label: string;
  attributes: Attr[];
  links: LinkRow[];
  existing: boolean;
  from?: string;
  sameLabelAs?: { type: string; label: string; from?: string };
  /** 「既にあるこの型に足す」を人が選んだ。 */
  attach: boolean;
  /** 下書きが最初に出した機械キー。合流をやめたときに戻す先。 */
  proposedType: string;
  include: boolean;
};
type Issue = { nodeId: string; title: string; path: string[]; include: boolean };
type Skipped = { nodeId: string; text: string; reason: string };
type Orphan = { type: string; label: string; name: string };

type Proposal = {
  documentId: string;
  documentLabel: string;
  objects: Obj[];
  issues: Issue[];
  skipped: Skipped[];
  orphans: Orphan[];
};

type MapSummary = { id: string; title: string };

type Result = {
  created: string[];
  updated: { type: string; addedAttributes: string[]; addedLinks: string[] }[];
  issuesCreated: number;
  issuesSkipped: number;
  prepared: { type: string; dataset: string; datasetId: string }[];
  widened: { type: string; dataset: string; columns: string[] }[];
  unfillable: { type: string; attributes: string[]; reason: string }[];
};

export function RequirementsView() {
  const [maps, setMaps] = useState<MapSummary[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [mapId, setMapId] = useState("");
  const [pasted, setPasted] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [specTitle, setSpecTitle] = useState("");
  const [specUrl, setSpecUrl] = useState("");

  useEffect(() => {
    fetch("/api/requirements/maps")
      .then((r) => r.json())
      .then((d) => {
        setConfigured(d.configured ?? false);
        setMaps(d.maps ?? []);
        if (d.maps?.length) setMapId(d.maps[0].id);
      })
      .catch(() => {
        setConfigured(false);
        setMaps([]);
      });
  }, []);

  async function post(path: string, body: unknown) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "処理に失敗しました");
    return data;
  }

  async function propose() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      let body: unknown;
      if (mapId) body = { mapId };
      else {
        const parsed = JSON.parse(pasted);
        // 貼り付けはマップ 1 件でも本文だけでも受ける（手元で試すときに楽なので）
        body = { map: parsed.doc ? parsed : { id: "pasted", title: "貼り付け", doc: parsed } };
      }
      const d = await post("/api/requirements/propose", body);
      setProposal({
        documentId: d.documentId,
        documentLabel: d.documentLabel,
        objects: (d.objects ?? []).map((o: Omit<Obj, "include" | "attach" | "proposedType">) => ({
          ...o,
          include: true,
          attach: false,
          proposedType: o.type,
          attributes: o.attributes.map((a) => ({ ...a, include: true })),
          links: o.links.map((l) => ({ ...l, cardinality: "one" as const, include: true })),
        })),
        issues: (d.issues ?? []).map((i: Omit<Issue, "include">) => ({ ...i, include: true })),
        skipped: d.skipped ?? [],
        orphans: d.orphans ?? [],
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "読み取れませんでした");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!proposal) return;
    setBusy(true);
    setError("");
    try {
      const d = await post("/api/requirements/apply", {
        documentId: proposal.documentId,
        documentLabel: proposal.documentLabel,
        objects: proposal.objects
          .filter((o) => o.include)
          .map((o) => ({
            nodeId: o.nodeId,
            type: o.type,
            label: o.label,
            attach: o.attach,
            attributes: o.attributes
              .filter((a) => a.include)
              .map(({ nodeId, name, label, type, description }) => ({
                nodeId,
                name,
                label,
                type,
                description,
              })),
            links: o.links
              .filter((l) => l.include)
              .map(({ relationId, name, label, to, cardinality }) => ({
                relationId,
                name,
                label,
                to,
                cardinality,
              })),
          })),
        issues: proposal.issues
          .filter((i) => i.include)
          .map((i) => ({
            nodeId: i.nodeId,
            title: i.title,
            body: `要件マップ「${proposal.documentLabel}」の ${i.path.join(" > ")} で未確認`,
          })),
      });
      setResult(d.result);
      setProposal(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "確定できませんでした");
    } finally {
      setBusy(false);
    }
  }

  async function makeSpecMap() {
    setBusy(true);
    setError("");
    setSpecUrl("");
    try {
      const d = await post("/api/requirements/spec-map", { title: specTitle.trim() });
      setSpecUrl(d.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "作成できませんでした");
    } finally {
      setBusy(false);
    }
  }

  /**
   * 型を書き換える。機械キーを直したときは、**その型を指しているリンクの参照先も直す**。
   * ここを追従させないと、下書きのキーのまま残ったリンクが確定時に
   * 「参照先がありません」で弾かれる（画面では気づけない）。
   */
  const setObj = (i: number, patch: Partial<Obj>) =>
    setProposal((p) => {
      if (!p) return p;
      const before = p.objects[i].type;
      const after = patch.type;
      const objects = p.objects.map((o, j) => (j === i ? { ...o, ...patch } : o));
      if (after === undefined || after === before) return { ...p, objects };
      return {
        ...p,
        objects: objects.map((o) => ({
          ...o,
          links: o.links.map((l) => (l.to === before ? { ...l, to: after } : l)),
        })),
      };
    });
  const setAttr = (i: number, k: number, patch: Partial<Attr>) =>
    setObj(i, {
      attributes:
        proposal?.objects[i].attributes.map((a, j) => (j === k ? { ...a, ...patch } : a)) ?? [],
    });

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">要件マップから作る</h1>
        <p className="text-sm text-muted-foreground mt-1">
          ヒアリングで描いた図を読み込み、型・属性・関係の下書きを出します。
          下書きのままでは何も書き込みません ―― 確認して確定したものだけが定義になります。
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* 1. 読み込む */}
      <section className="rounded-lg border px-4 py-4 space-y-3">
        <div className="text-sm font-medium">1. 要件マップを選ぶ</div>
        {maps === null ? (
          <div className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-3.5 animate-spin" />
            読み込み中
          </div>
        ) : configured && maps.length > 0 ? (
          <StyledSelect
            value={mapId}
            onChange={setMapId}
            options={maps.map((m) => [m.id, m.title || m.id] as [string, string])}
          />
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {configured
                ? "マップがまだありません。"
                : "要件マップとの接続が未設定です。"}
              書き出した JSON を貼り付けても読み込めます。
            </p>
            <Textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder='{"root": {"id": "...", "text": "...", "children": []}}'
              className="h-28 font-mono text-xs"
            />
          </div>
        )}
        <Button onClick={propose} disabled={busy || (!mapId && !pasted.trim())}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          下書きを作る
        </Button>
      </section>

      {/* 2. 確認する */}
      {proposal && (
        <section className="rounded-lg border px-4 py-4 space-y-4">
          <div>
            <div className="text-sm font-medium">2. 確認して直す</div>
            <p className="text-xs text-muted-foreground mt-1">
              機械キーは下書きです。日本語から自動では決められないので、
              分かりやすい名前に直してください。型も推定なので確認が要ります。
            </p>
          </div>

          {proposal.objects.map((o, i) => (
            <div key={o.nodeId} className="rounded-md border px-3 py-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="checkbox"
                  checked={o.include}
                  onChange={(e) => setObj(i, { include: e.target.checked })}
                  aria-label={`${o.label} を取り込む`}
                />
                <span className="text-sm font-medium">{o.label}</span>
                <span
                  className={
                    "rounded px-1.5 py-0.5 text-[11px] " +
                    (o.existing ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")
                  }
                >
                  {o.existing ? "既にある型を更新" : "新しい型"}
                </span>
                {/* 別の話から生まれた型を、同じ概念だと思って広げてしまうのを防ぐ材料 */}
                {(o.existing || o.attach) && (o.from ?? o.sameLabelAs?.from) && (
                  <span className="text-[11px] text-muted-foreground">
                    出所: {o.from ?? o.sameLabelAs?.from}
                  </span>
                )}
                <Input
                  value={o.type}
                  onChange={(e) => setObj(i, { type: e.target.value })}
                  disabled={!o.include || o.existing}
                  className="h-8 w-48 font-mono text-xs"
                  aria-label="型の機械キー"
                />
              </div>

              {/* 同じ表示名の型が別のヒアリングで既に作られている。
                  機械には同じものか別物か判断できないので、人に選ばせる */}
              {o.include && o.sameLabelAs && (
                <label className="flex flex-wrap items-center gap-2 rounded bg-accent/40 px-2 py-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={o.attach}
                    onChange={(e) =>
                      setObj(i, {
                        attach: e.target.checked,
                        type: e.target.checked
                          ? (o.sameLabelAs?.type ?? o.type)
                          : o.proposedType,
                      })
                    }
                  />
                  <span>
                    同じ名前の型「{o.sameLabelAs.label}」が既にあります
                    {o.sameLabelAs.from && `（出所: ${o.sameLabelAs.from}）`}。
                    <b>同じものならチェックして足す</b>、別物ならそのまま新しい型にする。
                  </span>
                </label>
              )}

              {o.include && o.attributes.length > 0 && (
                <div className="pl-6 space-y-1.5">
                  {o.attributes.map((a, k) => (
                    <div key={a.nodeId} className="flex flex-wrap items-center gap-2">
                      <input
                        type="checkbox"
                        checked={a.include}
                        onChange={(e) => setAttr(i, k, { include: e.target.checked })}
                        aria-label={`${a.label} を取り込む`}
                      />
                      <span className="text-sm w-40 truncate" title={a.description ?? a.label}>
                        {a.label}
                      </span>
                      <Input
                        value={a.name}
                        onChange={(e) => setAttr(i, k, { name: e.target.value })}
                        disabled={!a.include || a.existing}
                        className="h-8 w-44 font-mono text-xs"
                        aria-label="属性の機械キー"
                      />
                      <div className="w-32">
                        <StyledSelect
                          value={a.type}
                          onChange={(v) => setAttr(i, k, { type: v as AttributeType })}
                          disabled={!a.include || a.existing}
                          options={TYPES}
                          className="h-8 text-xs"
                        />
                      </div>
                      {a.existing && (
                        <span className="text-[11px] text-muted-foreground">
                          既存（型は変えません）
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {o.include &&
                o.links.map((l, k) => (
                  <div key={l.relationId} className="pl-6 flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      checked={l.include}
                      onChange={(e) =>
                        setObj(i, {
                          links: o.links.map((x, j) =>
                            j === k ? { ...x, include: e.target.checked } : x,
                          ),
                        })
                      }
                      aria-label={`${l.label} を取り込む`}
                    />
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    <span className="text-sm">
                      {l.label} →{" "}
                      {proposal.objects.find((x) => x.type === l.to)?.label ?? l.to}
                      <span className="font-mono text-xs text-muted-foreground"> ({l.to})</span>
                    </span>
                    <div className="w-32">
                      <StyledSelect
                        value={l.cardinality}
                        onChange={(v) =>
                          setObj(i, {
                            links: o.links.map((x, j) =>
                              j === k ? { ...x, cardinality: v as "one" | "many" } : x,
                            ),
                          })
                        }
                        disabled={!l.include}
                        options={[
                          ["one", "1件を指す"],
                          ["many", "複数を指す"],
                        ]}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                ))}
            </div>
          ))}

          {proposal.issues.length > 0 && (
            <div className="rounded-md border px-3 py-3 space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <CircleDot className="size-3.5" />
                まだ聞けていないこと（{proposal.issues.length}件）
              </div>
              <p className="text-xs text-muted-foreground">
                マップで未チェックのまま残っている項目です。課題として登録し、
                聞きに行く先を残します。
              </p>
              {proposal.issues.map((issue, i) => (
                <div key={issue.nodeId} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={issue.include}
                    onChange={(e) =>
                      setProposal((p) =>
                        p
                          ? {
                              ...p,
                              issues: p.issues.map((x, j) =>
                                j === i ? { ...x, include: e.target.checked } : x,
                              ),
                            }
                          : p,
                      )
                    }
                    aria-label={`${issue.title} を課題にする`}
                  />
                  <span className="text-sm">{issue.title}</span>
                  <span className="text-[11px] text-muted-foreground truncate">
                    {issue.path.join(" > ")}
                  </span>
                </div>
              ))}
            </div>
          )}

          {proposal.orphans.length > 0 && (
            <div className="rounded-md border px-3 py-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <Info className="size-3.5" />
                図には無いが定義に残っているもの（{proposal.orphans.length}件）
              </div>
              <p className="text-xs text-muted-foreground">
                消しません ―― 属性を消すと、既に入っている値が読めなくなります。
                本当に不要なら「オントロジー」画面で消してください。
              </p>
              {proposal.orphans.map((o) => (
                <div key={`${o.type}.${o.name}`} className="text-sm">
                  {o.label}
                  <span className="font-mono text-xs text-muted-foreground"> （{o.type}.{o.name}）</span>
                </div>
              ))}
            </div>
          )}

          {proposal.skipped.length > 0 && (
            <details className="rounded-md border px-3 py-2">
              <summary className="text-sm cursor-pointer flex items-center gap-1.5">
                <Info className="size-3.5 text-muted-foreground" />
                読まなかったもの（{proposal.skipped.length}件）
              </summary>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {proposal.skipped.map((s) => (
                  <li key={s.nodeId}>
                    <span className="text-foreground">{s.text || "（空）"}</span> — {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <Button onClick={apply} disabled={busy}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            確定して定義に書き込む
          </Button>
        </section>
      )}

      {result && (
        <section className="rounded-lg border px-4 py-4 space-y-2">
          <div className="text-sm font-medium">取り込みました</div>
          <ul className="text-sm text-muted-foreground space-y-1">
            {result.created.length > 0 && <li>新しい型: {result.created.join("・")}</li>}
            {result.updated.map((u) => (
              <li key={u.type}>
                {u.type}: 属性 {u.addedAttributes.length}件 / 関係 {u.addedLinks.length}件を追加
              </li>
            ))}
            <li>
              課題: {result.issuesCreated}件を登録
              {result.issuesSkipped > 0 && `（${result.issuesSkipped}件は登録済みなので作りません）`}
            </li>
          </ul>
          {result.prepared.length > 0 && (
            <div className="rounded-md border px-3 py-2 space-y-1">
              <div className="text-sm font-medium">値を入れる入れ物も用意しました</div>
              <p className="text-xs text-muted-foreground">
                空のデータセットと、それを型に変えるパイプラインです。
                値は入っていません ―― 入れた値だけが実データになります。
                見分ける鍵は <span className="font-mono">id</span> 列にしてあるので、
                本当の鍵が決まったらパイプライン画面で変えてください。
              </p>
              {result.prepared.map((p) => (
                <Link
                  key={p.datasetId}
                  href={`/datasets?id=${encodeURIComponent(p.datasetId)}`}
                  className="block text-sm text-primary hover:opacity-70"
                >
                  {p.dataset} に値を入れる
                </Link>
              ))}
            </div>
          )}
          {result.widened.length > 0 && (
            <div className="rounded-md border px-3 py-2 space-y-1">
              <div className="text-sm font-medium">入れ物に列を足しました</div>
              <p className="text-xs text-muted-foreground">
                増えた属性の分だけ列を足し、オブジェクト化の対応も広げています。
                既にある行はその列が空のままです ―― 埋めるのは人です。
              </p>
              {result.widened.map((w) => (
                <div key={w.type} className="text-sm">
                  {w.dataset}: <span className="font-mono text-xs">{w.columns.join("・")}</span>
                </div>
              ))}
            </div>
          )}
          {result.unfillable.length > 0 && (
            <div className="rounded-md border border-primary/40 px-3 py-2 space-y-1">
              <div className="text-sm font-medium">まだ値を入れられない属性があります</div>
              {result.unfillable.map((u) => (
                <div key={u.type} className="text-sm">
                  {u.type}: <span className="font-mono text-xs">{u.attributes.join("・")}</span>
                  <div className="text-xs text-muted-foreground">{u.reason}</div>
                </div>
              ))}
            </div>
          )}
          <Link href="/ontology" className="inline-flex items-center gap-1 text-sm text-primary">
            オントロジーで確認する
            <ArrowRight className="size-3.5" />
          </Link>
        </section>
      )}

      {/* 仕様マップを戻す */}
      <section className="rounded-lg border px-4 py-4 space-y-3">
        <div>
          <div className="text-sm font-medium">できた仕様を図にして戻す</div>
          <p className="text-xs text-muted-foreground mt-1">
            今の型・属性・関係を、要件マップ側に<b>新しいマップ</b>として作ります。
            ヒアリングのマップには書き戻しません ―― 顧客が言ったことと、
            こちらが決めたことは別の紙にしておきます。送るのは定義だけで、実データは出ません。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            value={specTitle}
            onChange={(e) => setSpecTitle(e.target.value)}
            placeholder="例: 受注管理システム 仕様"
            className="h-9 w-72"
          />
          <Button variant="outline" onClick={makeSpecMap} disabled={busy || !specTitle.trim()}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            仕様マップを作る
          </Button>
        </div>
        {specUrl && (
          <a
            href={specUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-primary"
          >
            作ったマップを開く
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </section>
    </div>
  );
}
