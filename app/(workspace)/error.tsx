"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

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
