"use client";

import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StyledSelect } from "@/components/ui/styled-select";

export const GRAPH_HEIGHT = "h-[360px]";

export const COMPACT_GRAPH_HEIGHT = "h-[180px]";

export function GraphCanvas({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative rounded-lg border overflow-hidden bg-muted/10",
        GRAPH_HEIGHT,
        className,
      )}
    >
      {children}
    </div>
  );
}

export function GraphCanvasMessage({
  title,
  hint,
}: {
  title: string;
  hint?: string;
}) {
  return (
    <div className="absolute inset-0 grid place-items-center p-6">
      <div className="max-w-sm space-y-1.5 text-center">
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

export function DeferredGraph({
  label,
  placeholder,
  options,
  value,
  onChange,
  prompt,
  promptHint,
  children,
  extra,
}: {
  label: string;
  placeholder: string;
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
  prompt: string;
  promptHint?: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
        <StyledSelect
          value={value}
          onChange={onChange}
          options={[["", placeholder], ...options]}
          className="max-w-xs"
        />
        {extra}
      </div>
      {value ? (
        children
      ) : (
        <GraphCanvas>
          <GraphCanvasMessage title={prompt} hint={promptHint} />
        </GraphCanvas>
      )}
    </div>
  );
}

export function GraphCanvasLoading({ className }: { className?: string }) {
  return (
    <GraphCanvas className={className}>
      <GraphCanvasMessage title="図を読み込んでいます…" />
    </GraphCanvas>
  );
}
