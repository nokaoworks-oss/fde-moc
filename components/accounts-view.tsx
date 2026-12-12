"use client";

import { useState } from "react";
import { Loader2, Trash2, UserPlus, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StyledSelect } from "@/components/ui/styled-select";
import { SelectOne } from "@/components/ui/pickers";
import { IssueButton } from "@/components/issue-button";
import type { Member, Role } from "@/lib/accounts/roles";

/** 最終ログイン。空＝一度も入っていない（写しがまだ発行元の値になっていない）。 */
function seen(iso: string): string {
  if (!iso) return "未ログイン";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "不明"
    : d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
}

/**
 * アカウント管理。
 *
 * **ここでログインは作れない。** 認証（登録・パスワード・招待）は発行元が持つ。
 * この画面が決めるのは、すでにログインできる人の **この作業空間での役割** だけ。
 * その境目を画面に書いておかないと、「招待したのに入れない」の原因が分からなくなる。
 */
export function AccountsView({
  authConfigured,
  role,
  me,
  initial,
  serviceAdmins,
}: {
  authConfigured: boolean;
  role: Role;
  me: { userId: string; email: string; plan: string } | null;
  initial: Member[];
  /** 本サービスの運営者が指名した管理者のメール。 */
  serviceAdmins: string[];
}) {
  // 指名された人はこの画面から変えられない（環境変数が勝つ）。
  // **押せるのに効かない**より、押せないほうがよい
  const named = serviceAdmins.map((e) => e.trim().toLowerCase());
  const isNamed = (email: string) => email !== "" && named.includes(email.trim().toLowerCase());
  const [members, setMembers] = useState(initial);
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  // いま開いている 1 人。既定は「何も開いていない」
  const [openUser, setOpenUser] = useState("");
  const [newRole, setNewRole] = useState<Role>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(method: "PUT" | "DELETE", body: unknown) {
    setBusy(true);
    setError("");
    const res = await fetch("/api/accounts", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data: unknown = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) {
      const msg =
        data && typeof data === "object" && "error" in data ? String(data.error) : "失敗しました";
      setError(msg);
      return false;
    }
    const r = await fetch("/api/accounts");
    const fresh: unknown = await r.json().catch(() => null);
    if (fresh && typeof fresh === "object" && "members" in fresh)
      setMembers(fresh.members as Member[]);
    return true;
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">アカウント管理</h1>
        <IssueButton target="アカウント管理" />
      </div>

      <section className="space-y-2 rounded-lg border bg-card p-4">
        <h2 className="text-sm font-semibold">いまのログイン</h2>
        {!authConfigured ? (
          <p className="text-sm text-muted-foreground">
            単体インストールとして動いています（認証なし）。この端末から触る人がすべての操作をできます。
            複数人で使うには、発行元の設定（<code>SUPABASE_URL</code> と{" "}
            <code>SUPABASE_ANON_KEY</code>）を入れます。
          </p>
        ) : me ? (
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[6rem_1fr]">
            <dt className="text-muted-foreground">メール</dt>
            <dd>{me.email || "（不明）"}</dd>
            <dt className="text-muted-foreground">プラン</dt>
            <dd>{me.plan || "（不明）"}</dd>
            <dt className="text-muted-foreground">役割</dt>
            <dd>
              <Badge variant={role === "admin" ? "default" : "secondary"}>
                {role === "admin" ? "管理者" : "一般ユーザー"}
              </Badge>
            </dd>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">ログインしていません。</p>
        )}
      </section>

      {role !== "admin" ? (
        <p className="text-sm text-muted-foreground">
          名簿を見られるのは管理者だけです。
        </p>
      ) : !authConfigured ? (
        <p className="text-sm text-muted-foreground">
          認証がないので名簿はありません。
        </p>
      ) : (
        <>
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">この作業空間の人</h2>
            <p className="text-xs text-muted-foreground">
              ログインそのものは発行元（要件マップ側のアカウント）にあります。ここで決めるのは役割だけで、
              外してもその人のログインは消えません。氏名とメールは
              <strong>発行元の写し</strong>で、本人がログインするたびに書き直します
              ―― だから最終ログインより新しい変更は映っていません。
            </p>
            {serviceAdmins.length > 0 && (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs leading-relaxed">
                <strong>
                  本サービスの運営者が、{serviceAdmins.join("、")} を管理者として指名しています。
                </strong>
                下の名簿には載りませんが、管理者としてこの作業空間のすべてを開けます。
                この画面からは外せません（外せる仕組みにすると、立ち上げ直後に
                運営者が締め出されるため）。不要になったら運営者に連絡してください。
              </p>
            )}
            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">まだ誰も登録されていません。</p>
            ) : (
              <ul className="space-y-1.5">
                {/*
                  **名簿を全部広げない。** 1 人あたり 3 行あるので、席が増えるほど
                  この画面は名簿を読む画面になる。選んだ 1 人だけを開く。
                */}
                <li>
                  <SelectOne
                    label="開く人"
                    value={openUser}
                    options={members.map((m) => ({
                      value: m.userId,
                      label: `${m.displayName || m.email || m.userId}${m.role === "admin" ? "（管理者）" : ""}`,
                    }))}
                    onChange={setOpenUser}
                  />
                </li>
                {members.filter((m) => m.userId === openUser).map((m) => (
                  <li
                    key={m.userId}
                    className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {m.role === "admin" ? (
                        <ShieldCheck className="size-4 shrink-0 text-primary" />
                      ) : (
                        <User className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm">
                          {m.displayName || m.email || m.userId}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {m.displayName ? `${m.email || "（メール不明）"} ・ ` : ""}
                          {m.userId}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          最終ログイン: {seen(m.lastSeenAt)}
                          {m.idpGroups.length > 0 && ` ・ IdP: ${m.idpGroups.join("、")}`}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {isNamed(m.email) && (
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          運営者が指名
                        </Badge>
                      )}
                      <StyledSelect
                        value={m.role}
                        onChange={(v) =>
                          // 氏名も一緒に送る。送らないと、役割を変えただけで写しが消える
                          send("PUT", {
                            userId: m.userId,
                            email: m.email,
                            displayName: m.displayName,
                            role: v,
                          })
                        }
                        disabled={busy || isNamed(m.email)}
                        options={[
                          ["admin", "管理者"],
                          ["member", "一般ユーザー"],
                        ]}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || isNamed(m.email)}
                        onClick={() => send("DELETE", { userId: m.userId })}
                        title={
                          isNamed(m.email)
                            ? "運営者が指名した管理者なので、ここからは外せません"
                            : "この作業空間から外す"
                        }
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">人を追加する</h2>
            <p className="text-xs text-muted-foreground">
              発行元の利用者 id で指定します。氏名やメールは変わりますが、id は変わらないので
              鍵にできます。<strong>初回ログインで自動的にここへ載ります</strong>ので、
              ふつうは手で足す必要はありません（載っても付与がゼロなので何も開けません）。
              先に名前を出しておきたいときだけ使ってください。
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1">
                <span className="block text-xs text-muted-foreground">利用者 id</span>
                <Input
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="発行元の id"
                  className="h-8 w-64"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-xs text-muted-foreground">氏名（表示用）</span>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="能登 太郎"
                  className="h-8 w-40"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-xs text-muted-foreground">メール（表示用）</span>
                <Input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="h-8 w-56"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-xs text-muted-foreground">役割</span>
                <StyledSelect
                  value={newRole}
                  onChange={(v) => setNewRole(v as Role)}
                  options={[
                    ["member", "一般ユーザー"],
                    ["admin", "管理者"],
                  ]}
                />
              </label>
              <Button
                size="sm"
                disabled={!userId.trim() || busy}
                onClick={async () => {
                  if (
                    await send("PUT", {
                      userId: userId.trim(),
                      email: email.trim(),
                      displayName: displayName.trim(),
                      role: newRole,
                    })
                  ) {
                    setUserId("");
                    setDisplayName("");
                    setEmail("");
                  }
                }}
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <UserPlus className="size-3.5" />}
                追加
              </Button>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </section>
        </>
      )}
    </div>
  );
}
