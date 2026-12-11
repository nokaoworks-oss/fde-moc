"use client";

import { useState } from "react";
import { Loader2, Trash2, UserPlus, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StyledSelect } from "@/components/ui/styled-select";
import { IssueButton } from "@/components/issue-button";
import type { Member, Role } from "@/lib/accounts/roles";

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
}: {
  authConfigured: boolean;
  role: Role;
  me: { userId: string; email: string; plan: string } | null;
  initial: Member[];
}) {
  const [members, setMembers] = useState(initial);
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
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
              外してもその人のログインは消えません。
            </p>
            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">まだ誰も登録されていません。</p>
            ) : (
              <ul className="space-y-1.5">
                {members.map((m) => (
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
                        <span className="block truncate text-sm">{m.email || m.userId}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {m.userId}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <StyledSelect
                        value={m.role}
                        onChange={(v) =>
                          send("PUT", { userId: m.userId, email: m.email, role: v })
                        }
                        disabled={busy}
                        options={[
                          ["admin", "管理者"],
                          ["member", "一般ユーザー"],
                        ]}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => send("DELETE", { userId: m.userId })}
                        title="この作業空間から外す"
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
              発行元の利用者 id で指定します。表示名やメールは変わりますが、id は変わらないので
              鍵にできます。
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
                  if (await send("PUT", { userId: userId.trim(), email: email.trim(), role: newRole })) {
                    setUserId("");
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
