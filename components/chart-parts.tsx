"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChartViz } from "@/lib/ontology/schema";

export const VIZ_ITEMS: { viz: ChartViz; label: string }[] = [
  { viz: "bar", label: "横棒グラフ" }, { viz: "column", label: "縦棒グラフ" },
  { viz: "line", label: "折れ線グラフ" }, { viz: "area", label: "面グラフ" },
  { viz: "pie", label: "円グラフ" }, { viz: "donut", label: "ドーナツ" },
  { viz: "scatter", label: "散布図" }, { viz: "treemap", label: "ツリーマップ" },
  { viz: "funnel", label: "ファネル" }, { viz: "kpi", label: "数値カード" },
  { viz: "stacked", label: "積み上げ棒" },
];
export const VIZ_LABEL_MAP: Record<ChartViz, string> = Object.fromEntries(VIZ_ITEMS.map((v) => [v.viz, v.label])) as Record<ChartViz, string>;


export function VizThumb({ viz, size = 28 }: { viz: ChartViz; size?: number }) {
  const s = size;
  const p = 3;
  const common = { xmlns: "http://www.w3.org/2000/svg", viewBox: `0 0 ${s} ${s}`, width: s, height: s, className: "shrink-0" };
  const c1 = "#5952c8", c2 = "#2e74be", c3 = "#c33c6e";
  switch (viz) {
    case "bar": return (
      <svg {...common}>
        <rect x={p} y={4} width={s - 2 * p} height={5} rx={1} fill={c1} />
        <rect x={p} y={12} width={(s - 2 * p) * 0.65} height={5} rx={1} fill={c2} />
        <rect x={p} y={20} width={(s - 2 * p) * 0.4} height={5} rx={1} fill={c3} />
      </svg>
    );
    case "column": return (
      <svg {...common}>
        <rect x={4} y={6} width={5} height={s - p - 6} rx={1} fill={c1} />
        <rect x={12} y={12} width={5} height={s - p - 12} rx={1} fill={c2} />
        <rect x={20} y={3} width={5} height={s - p - 3} rx={1} fill={c3} />
      </svg>
    );
    case "line": return (
      <svg {...common}>
        <polyline points={`${p},${s - 8} ${s * 0.3},10 ${s * 0.6},16 ${s - p},6`} fill="none" stroke={c1} strokeWidth={2} strokeLinejoin="round" />
        {[[p, s - 8], [s * 0.3, 10], [s * 0.6, 16], [s - p, 6]].map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={2} fill={c1} />)}
      </svg>
    );
    case "area": return (
      <svg {...common}>
        <polygon points={`${p},${s - p} ${p},${s - 10} ${s * 0.4},8 ${s * 0.7},14 ${s - p},5 ${s - p},${s - p}`} fill={c1} opacity={0.3} />
        <polyline points={`${p},${s - 10} ${s * 0.4},8 ${s * 0.7},14 ${s - p},5`} fill="none" stroke={c1} strokeWidth={1.5} />
      </svg>
    );
    case "pie": return (
      <svg {...common}>
        <circle cx={s / 2} cy={s / 2} r={s / 2 - p} fill={c2} />
        <path d={`M${s / 2},${s / 2} L${s / 2},${p} A${s / 2 - p},${s / 2 - p} 0 1,1 ${p},${s / 2} Z`} fill={c1} />
        <path d={`M${s / 2},${s / 2} L${p},${s / 2} A${s / 2 - p},${s / 2 - p} 0 0,1 ${s * 0.35},${s - p - 1} Z`} fill={c3} />
      </svg>
    );
    case "donut": {
      const cx = s / 2, cy = s / 2, r = s / 2 - p, ir = r * 0.55;
      return (
        <svg {...common}>
          <circle cx={cx} cy={cy} r={r} fill={c2} />
          <path d={`M${cx},${cy} L${cx},${p} A${r},${r} 0 1,1 ${p},${cy} Z`} fill={c1} />
          <path d={`M${cx},${cy} L${p},${cy} A${r},${r} 0 0,1 ${s * 0.35},${s - p - 1} Z`} fill={c3} />
          <circle cx={cx} cy={cy} r={ir} fill="var(--color-card, white)" />
        </svg>
      );
    }
    case "scatter": return (
      <svg {...common}>
        {[[6, 18], [10, 8], [14, 14], [18, 6], [22, 12], [8, 22], [20, 20], [16, 10]].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={2} fill={c1} opacity={0.7} />
        ))}
      </svg>
    );
    case "treemap": return (
      <svg {...common}>
        <rect x={p} y={p} width={14} height={14} rx={1} fill={c1} />
        <rect x={19} y={p} width={s - 19 - p} height={8} rx={1} fill={c2} />
        <rect x={19} y={14} width={s - 19 - p} height={4} rx={1} fill={c3} />
        <rect x={p} y={20} width={10} height={s - 20 - p} rx={1} fill={c3} />
        <rect x={15} y={20} width={s - 15 - p} height={s - 20 - p} rx={1} fill={c2} />
      </svg>
    );
    case "funnel": return (
      <svg {...common}>
        <rect x={p} y={4} width={s - 2 * p} height={5} rx={1} fill={c1} />
        <rect x={p + 3} y={12} width={s - 2 * p - 6} height={5} rx={1} fill={c2} />
        <rect x={p + 7} y={20} width={s - 2 * p - 14} height={5} rx={1} fill={c3} />
      </svg>
    );
    case "kpi": return (
      <svg {...common}>
        <text x={s / 2} y={s / 2 + 1} textAnchor="middle" dominantBaseline="central" fontSize={14} fontWeight="bold" fill={c1}>42</text>
        <line x1={p + 2} y1={s - 5} x2={s - p - 2} y2={s - 5} stroke="currentColor" opacity={0.2} strokeWidth={1} />
      </svg>
    );
    case "stacked": return (
      <svg {...common}>
        <rect x={4} y={4} width={8} height={s - 2 * p - 2} rx={1} fill={c2} />
        <rect x={4} y={4} width={8} height={(s - 2 * p - 2) * 0.5} rx={1} fill={c1} />
        <rect x={14} y={10} width={8} height={s - p - 10} rx={1} fill={c2} />
        <rect x={14} y={10} width={8} height={(s - p - 10) * 0.6} rx={1} fill={c1} />
      </svg>
    );
  }
}

export function VizPicker({ value, onChange, items }: { value: ChartViz; onChange: (v: ChartViz) => void; items?: { viz: ChartViz; label: string }[] }) {
  const list = items ?? VIZ_ITEMS;
  const labelMap = Object.fromEntries(list.map((v) => [v.viz, v.label])) as Record<string, string>;
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 0 });

  const reposition = useCallback(() => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 256) });
  }, []);

  useEffect(() => {
    if (!open) return;
    reposition();
    const close = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open, reposition]);

  return (
    <div>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 h-9 rounded-md border bg-background px-2 text-sm hover:bg-accent/50"
      >
        <VizThumb viz={value} size={22} />
        <span className="flex-1 text-left truncate">{labelMap[value] ?? value}</span>
        <svg viewBox="0 0 12 12" className="size-3 shrink-0 text-muted-foreground"><path d="M3 5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      </button>
      {open && (
        <div
          ref={menuRef}
          className="fixed z-50 rounded-md border bg-popover shadow-lg p-1 max-h-72 overflow-auto"
          style={{ top: pos.top, left: pos.left, width: pos.width }}
        >
          {list.map(({ viz, label }) => (
            <button
              key={viz}
              onClick={() => { onChange(viz); setOpen(false); }}
              className={"flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-accent text-left" + (viz === value ? " bg-accent/60 font-medium" : "")}
            >
              <VizThumb viz={viz} size={28} />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
