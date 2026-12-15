"use client";

import { Download, ChevronDown } from "lucide-react";
import { Dropdown, DROPDOWN_ITEM } from "@/components/ui/pickers";

type Target =
  | { dataset: string }
  | { type: string }
  | { dashboard: string; params?: Record<string, string> }
  | { analysis: { paths: unknown[] }; pathId: string };

const FORMATS = [
  { key: "csv", label: "CSV" },
  { key: "xlsx", label: "Excel" },
  { key: "md", label: "Markdown" },
] as const;

function href(target: Target, format: string): string {
  const q = new URLSearchParams();
  if ("dataset" in target) q.set("dataset", target.dataset);
  else if ("type" in target) q.set("type", target.type);
  else if ("dashboard" in target) {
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
  const shown = FORMATS.filter((f) => formats.includes(f.key));
  const post = "analysis" in target ? target : null;
  return (
    <Dropdown
      className={"inline-block " + (className ?? "")}
      panelClassName="right-0 w-36"
      summary={
        <span className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          <Download className="size-3.5" />
          エクスポート
          <ChevronDown className="size-3.5" />
        </span>
      }
    >
      {shown.map((f) =>
        post ? (
          <form key={f.key} method="post" action="/api/export" className="contents">
            <input type="hidden" name="analysis" value={JSON.stringify(post.analysis)} />
            <input type="hidden" name="pathId" value={post.pathId} />
            <input type="hidden" name="format" value={f.key} />
            <button type="submit" className={DROPDOWN_ITEM}>
              {f.label}
            </button>
          </form>
        ) : (
          <a key={f.key} href={href(target, f.key)} className={DROPDOWN_ITEM}>
            {f.label}
          </a>
        ),
      )}
    </Dropdown>
  );
}
