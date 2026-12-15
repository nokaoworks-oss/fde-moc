"use client";

import { Lock } from "lucide-react";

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
            if (!withReturn) return;
            e.preventDefault();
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
