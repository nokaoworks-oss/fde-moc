import { Lock } from "lucide-react";

/**
 * 入れない人に見せる画面。
 *
 * 「ログインしていない」と「プランが足りない」を必ず別の文面にする。
 * 同じ「利用できません」にすると、料金を払えば解決する人がログインを試し続ける。
 */
export function AccessGate({
  title,
  message,
  actionLabel,
  actionHref,
}: {
  title: string;
  message: string;
  actionLabel: string;
  actionHref: string;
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
          className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          {actionLabel}
        </a>
      </div>
    </div>
  );
}
