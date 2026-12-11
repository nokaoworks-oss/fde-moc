"use client";

import Link from "next/link";
import { Check, Minus, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { IssueButton } from "@/components/issue-button";
import { SCREENS, can } from "@/lib/accounts/capabilities";
import type { Role } from "@/lib/accounts/roles";

/**
 * アクセス管理。**読むだけの画面。**
 *
 * 役割ごとの範囲は `lib/accounts/capabilities.ts` にあり、**画面からは変えられない**。
 * 変えられるようにすると、作業空間の人が自分の見える範囲を広げられる
 * （規約の「入ってよいかを判定するものを、入る側が書き換えられてはいけない」）。
 * 誰をどの役割にするかはアカウント管理で決める ―― そちらは変えてよい。
 */
export function AccessView({ role }: { role: Role }) {
  const ROLES: { key: Role; label: string; lead: string }[] = [
    { key: "admin", label: "管理者", lead: "すべてのデータ" },
    { key: "member", label: "一般ユーザー", lead: "オントロジーから右" },
  ];

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">アクセス管理</h1>
        <IssueButton target="アクセス管理" />
      </div>

      <section className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">境界はオントロジー</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          raw と加工の途中は、まだ正しいと決まっていないデータです。業務で使う人には、
          オントロジーとして完成したものから右だけを見せます。
          誰をどちらにするかは
          <Link href="/accounts" className="mx-1 underline underline-offset-2">
            アカウント管理
          </Link>
          で決めます。
        </p>
        <p className="text-xs text-muted-foreground">
          範囲そのものはこの画面からは変えられません。変えられると、作業空間の人が自分の見える範囲を
          広げられてしまうためです。
        </p>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="text-sm font-semibold">役割ごとに開ける画面</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-96 text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">画面</th>
                {ROLES.map((r) => (
                  <th key={r.key} className="w-28 py-1.5 font-medium">
                    {r.label}
                    <span className="block text-[10px] font-normal">{r.lead}</span>
                  </th>
                ))}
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
                  {ROLES.map((r) => (
                    <td key={r.key} className="py-1.5">
                      {can(r.key, s.cap) ? (
                        <Check className="size-4 text-primary" />
                      ) : (
                        <Minus className="size-4 text-muted-foreground/50" />
                      )}
                    </td>
                  ))}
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
