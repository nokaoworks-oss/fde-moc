"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

const SEARCHABLE_FROM = 8;

export type PickerOption = { value: string; label: string };

export function SelectOne({
  label,
  value,
  options,
  onChange,
  emptyLabel = "選んでください",
  className,
}: {
  label: string;
  value: string;
  options: PickerOption[];
  onChange: (v: string) => void;
  emptyLabel?: string;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-wrap items-center gap-2 text-sm", className)}>
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 min-w-56 max-w-full rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{emptyLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="text-xs text-muted-foreground">全 {options.length} 件</span>
    </label>
  );
}

export function Dropdown({
  summary,
  children,
  className,
  panelClassName,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  panelClassName?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      const el = ref.current;
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) el.open = false;
    }
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, []);
  return (
    <details ref={ref} className={cn("relative", className)}>
      <summary className="cursor-pointer list-none marker:content-none">{summary}</summary>
      <div
        className={cn(
          "absolute z-20 mt-1 max-h-72 overflow-auto rounded-md border bg-card p-1 shadow-md",
          panelClassName,
        )}
      >
        {children}
      </div>
    </details>
  );
}

export const DROPDOWN_ITEM =
  "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent";

export function MultiSelect({
  label,
  options,
  value,
  onChange,
  emptyLabel = "（配っていません）",
}: {
  label: string;
  options: PickerOption[];
  value: string[];
  onChange: (next: string[]) => void;
  emptyLabel?: string;
}) {
  const [q, setQ] = useState("");

  const chosen = options.filter((o) => value.includes(o.value));
  const shown = q
    ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()))
    : options;

  function toggle(v: string) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }

  return (
    <div className="flex flex-wrap items-start gap-2 text-sm">
      <span className="pt-1.5 text-muted-foreground">{label}</span>
      <Dropdown
        className="min-w-0 flex-1"
        panelClassName="w-full"
        summary={
          <span className="flex items-center gap-2 rounded-md border bg-background px-2 py-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {chosen.length === 0 ? (
                <span className="text-muted-foreground">{emptyLabel}</span>
              ) : (
                chosen.map((o) => o.label).join("、")
              )}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {chosen.length} / {options.length}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </span>
        }
      >
        {options.length >= SEARCHABLE_FROM && (
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="絞り込む…"
            className="mb-1 h-8 text-sm"
          />
        )}
        {shown.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">見つかりません</p>
        )}
        {shown.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              onClick={() => toggle(o.value)}
              className={cn(DROPDOWN_ITEM, on && "font-medium")}
            >
              <Check className={cn("size-4 shrink-0", on ? "opacity-100" : "opacity-0")} />
              <span className="min-w-0 truncate">{o.label}</span>
            </button>
          );
        })}
      </Dropdown>
    </div>
  );
}

export function AutoSubmitSelect({
  name,
  value,
  options,
  emptyLabel = "選んでください",
}: {
  name: string;
  value: string;
  options: PickerOption[];
  emptyLabel?: string;
}) {
  return (
    <>
      {}
      <select
        key={value}
        name={name}
        defaultValue={value}
        autoComplete="off"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-9 min-w-56 max-w-full rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{emptyLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="h-9 rounded-md border px-3 text-sm">
          開く
        </button>
      </noscript>
    </>
  );
}
