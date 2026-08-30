"use client";

import { Download } from "lucide-react";

/**
 * 書き出しの導線（共通部品）。
 * 対象（データセット / オントロジーの型 / 業務アプリ）を渡すだけで、
 * CSV・Excel・Markdown のリンクになる。生成は /api/export が一手に引き受ける。
 */

type Target =
  | { dataset: string }
  | { type: string }
  | { dashboard: string; params?: Record<string, string> };

const FORMATS = [
  { key: "csv", label: "CSV" },
  { key: "xlsx", label: "Excel" },
  { key: "md", label: "Markdown" },
] as const;

function href(target: Target, format: string): string {
  const q = new URLSearchParams();
  if ("dataset" in target) q.set("dataset", target.dataset);
  else if ("type" in target) q.set("type", target.type);
  else {
    q.set("dashboard", target.dashboard);
    for (const [k, v] of Object.entries(target.params ?? {})) q.set(`p_${k}`, v);
  }
  q.set("format", format);
  return `/api/export?${q.toString()}`;
}

export function ExportButtons({
  target,
  formats = ["csv", "xlsx", "md"],
  className,
}: {
  target: Target;
  formats?: readonly string[];
  className?: string;
}) {
  return (
    <div className={"inline-flex items-center gap-1 " + (className ?? "")}>
      <Download className="size-3.5 text-muted-foreground" />
      {FORMATS.filter((f) => formats.includes(f.key)).map((f) => (
        <a
          key={f.key}
          href={href(target, f.key)}
          className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          title={`${f.label} で書き出す`}
        >
          {f.label}
        </a>
      ))}
    </div>
  );
}
