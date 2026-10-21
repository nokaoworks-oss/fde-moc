"use client";

import { Lock } from "lucide-react";

/**
 * 入れない人に見せる画面。
 *
 * 「ログインしていない」と「プランが足りない」を必ず別の文面にする。
 * 同じ「利用できません」にすると、料金を払えば解決する人がログインを試し続ける。
 *
 * ログインへ送るときは、いま開こうとしていた場所を next で渡す。
 * サーバ側では「どの URL を開こうとしたか」が確実に取れないので、画面で足す。
 * 素の href も残してあるので、JS が動かなくてもログインには行ける
 * （戻り先が付かないだけ）。
 *
 * 受け取る側（要件マップ）が許可リストを持つまで next は無視されるが、
 * それでも壊れないので、順番を気にせず先に入れてよい。
 * 詳細は docs/depsmind/safe-next-subdomain.md。
 */
export function AccessGate({
  title,
  message,
  actionLabel,
  actionHref,
  withReturn,
}: {
  title: string;
  message: string;
  actionLabel: string;
  actionHref: string;
  /** ログインのように「戻ってきてほしい」導線でだけ付ける。 */
  withReturn?: boolean;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md rounded-lg border px-6 py-6 space-y-3">
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-muted-foreground" />
          <h1 className="text-base font-semibold tracking-tight">{title}</h1>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
        <a
          href={actionHref}
          onClick={(e) => {
            // 戻り先はクリックの瞬間に組み立てる。描画時に state へ入れると
            // 余計な再描画を挟むうえ、ここで得たいのは「今いる場所」だけ。
            if (!withReturn) return;
            e.preventDefault();
            // 遷移先は **別ホスト**（要件マップのログイン）なので、Next のルーターでは行けない。
            // eslint の no-location-assign-relative-destination は内部ページ向けの規則で、
            // ここには当たらない（静的には外部かどうか判断できないため警告になる）。
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign(
              `${actionHref}?next=${encodeURIComponent(window.location.href)}`,
            );
          }}
          className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          {actionLabel}
        </a>
      </div>
    </div>
  );
}
