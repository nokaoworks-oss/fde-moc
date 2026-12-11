"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

/**
 * 画面の中で起きた、予期しないエラーの受け皿。
 *
 * **権限で止まったときはここに来ない。** server component から例外を投げると
 * 本番ではメッセージが伏せられ（Next が中身を伏せて digest だけ渡す）、
 * 「壊れた」と「配られていない」が区別できなくなる。権限は投げずに
 * `NotPermitted` を描くこと（`app/dashboard/print/page.tsx` がその形）。
 *
 * ここに来るのは本当に想定外のものだけなので、再読み込みと、
 * ログを突き合わせるための識別子を出す。
 */
export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // instanceof で絞っても型が付かない（error.tsx の props は unknown）ので、
  // 絞ったうえで読む形を明示する
  const err = error instanceof Error ? (error as Error & { digest?: string }) : undefined;

  return (
    <div className="max-w-xl space-y-3 rounded-lg border bg-card p-5">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
        <h1 className="text-base font-semibold tracking-tight">表示できませんでした</h1>
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed">
        この画面の処理が途中で止まりました。やり直しても直らないときは、
        下の識別子を添えて管理者に伝えてください。
      </p>
      {err?.message && (
        <p className="rounded bg-muted px-3 py-2 font-mono text-xs break-all">{err.message}</p>
      )}
      {err?.digest && (
        <p className="text-xs text-muted-foreground">識別子: {err.digest}</p>
      )}
      <button
        onClick={() => retry()}
        className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
      >
        もう一度試す
      </button>
    </div>
  );
}
