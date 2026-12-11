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

// ブランドの 3 色（スカイ・ペリウィンクル・ブラッシュ）を濃淡で展開したもの。
// 同系色なので、隣り合う系列が見分けにくいときは明るさの差が大きい順に当たる並びにしてある。
export const PALETTE = ["#5952c8", "#2e74be", "#c33c6e", "#8fc6ee", "#3b3596", "#f7bed3", "#7c82a6", "#b7b1e2"];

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

/* ---------- チャートレンダラー ---------- */

export type KvData = { key: string; value: number }[];

export function KvChartView({ data, viz }: { data: KvData; viz: ChartViz }) {
  if (data.length === 0) return <p className="text-xs text-muted-foreground">集計結果がありません。</p>;
  if (viz === "kpi") return <KpiCard data={data} />;
  if (viz === "pie" || viz === "donut") return <PieChart data={data} donut={viz === "donut"} />;
  if (viz === "column") return <ColumnChart data={data} />;
  if (viz === "line" || viz === "area") return <LineAreaChart data={data} fill={viz === "area"} />;
  if (viz === "treemap") return <TreemapChart data={data} />;
  if (viz === "funnel") return <FunnelChart data={data} />;
  return <BarChart data={data} />;
}

export function BarChart({ data }: { data: KvData }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-1.5">
      {data.slice(0, 12).map((d, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className="w-32 shrink-0 truncate text-muted-foreground" title={d.key}>{d.key || "(空)"}</span>
          <div className="flex-1 bg-muted rounded-sm h-4 overflow-hidden">
            <div className="h-full rounded-sm" style={{ width: `${(d.value / max) * 100}%`, background: PALETTE[i % PALETTE.length] }} />
          </div>
          <span className="w-16 shrink-0 text-right font-medium">{d.value.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

export function ColumnChart({ data }: { data: KvData }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  const items = data.slice(0, 12);
  return (
    <div className="space-y-1">
      <div className="flex items-end gap-1 h-36">
        {items.map((d, i) => (
          <div key={i} className="flex-1 flex flex-col items-center justify-end h-full">
            <span className="text-[10px] font-medium mb-0.5">{d.value.toLocaleString()}</span>
            <div className="w-full rounded-t-sm" style={{ height: `${(d.value / max) * 100}%`, background: PALETTE[i % PALETTE.length] }} />
          </div>
        ))}
      </div>
      <div className="flex gap-1">
        {items.map((d, i) => (
          <div key={i} className="flex-1 text-[10px] text-muted-foreground text-center truncate" title={d.key}>{d.key || "(空)"}</div>
        ))}
      </div>
    </div>
  );
}

export function PieChart({ data, donut }: { data: KvData; donut: boolean }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const stops = data.map((d, i) => {
    const before = data.slice(0, i).reduce((s, x) => s + x.value, 0);
    return `${PALETTE[i % PALETTE.length]} ${(before / total) * 100}% ${((before + d.value) / total) * 100}%`;
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="size-32 rounded-full relative" style={{ background: `conic-gradient(${stops.join(", ")})` }}>
        {donut && <div className="absolute inset-4 rounded-full bg-card" />}
      </div>
      <ul className="text-xs space-y-1">
        {data.slice(0, 8).map((d, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="size-3 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="text-muted-foreground">{d.key || "(空)"}</span>
            <span className="font-medium">{d.value.toLocaleString()}</span>
            <span className="text-muted-foreground">({((d.value / total) * 100).toFixed(1)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LineAreaChart({ data, fill }: { data: KvData; fill: boolean }) {
  const items = data.slice(0, 30);
  if (items.length < 2) return <p className="text-xs text-muted-foreground">折れ線には2点以上必要です。</p>;
  const max = Math.max(...items.map((d) => d.value), 1);
  const w = 400, h = 140, px = 10, py = 10;
  const points = items.map((d, i) => ({
    x: px + (i / (items.length - 1)) * (w - 2 * px),
    y: py + (1 - d.value / max) * (h - 2 * py),
  }));
  const polyline = points.map((p) => `${p.x},${p.y}`).join(" ");
  const polygon = `${px},${h - py} ${polyline} ${w - px},${h - py}`;
  return (
    <div className="space-y-1">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-w-lg">
        {fill && <polygon points={polygon} fill={PALETTE[0]} opacity="0.2" />}
        <polyline points={polyline} fill="none" stroke={PALETTE[0]} strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3" fill={PALETTE[0]} />)}
      </svg>
      <div className="flex justify-between text-[10px] text-muted-foreground px-2">
        <span>{items[0].key}</span>
        {items.length > 2 && <span>{items[Math.floor(items.length / 2)].key}</span>}
        <span>{items[items.length - 1].key}</span>
      </div>
    </div>
  );
}

export function ScatterChart({ data }: { data: { x: number; y: number }[] }) {
  if (data.length === 0) return <p className="text-xs text-muted-foreground">データがありません。</p>;
  const xMin = Math.min(...data.map((d) => d.x)), xMax = Math.max(...data.map((d) => d.x));
  const yMin = Math.min(...data.map((d) => d.y)), yMax = Math.max(...data.map((d) => d.y));
  const xR = xMax - xMin || 1, yR = yMax - yMin || 1;
  const w = 400, h = 200, px = 20, py = 15;
  return (
    <div className="space-y-1">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-w-lg">
        <line x1={px} y1={h - py} x2={w - px} y2={h - py} stroke="currentColor" opacity="0.2" />
        <line x1={px} y1={py} x2={px} y2={h - py} stroke="currentColor" opacity="0.2" />
        {data.slice(0, 500).map((d, i) => (
          <circle key={i} cx={px + ((d.x - xMin) / xR) * (w - 2 * px)} cy={py + (1 - (d.y - yMin) / yR) * (h - 2 * py)} r="3" fill={PALETTE[0]} opacity="0.7" />
        ))}
      </svg>
      <div className="flex justify-between text-[10px] text-muted-foreground px-5">
        <span>{xMin.toLocaleString()}</span><span>{xMax.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function TreemapChart({ data }: { data: KvData }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const items = data.slice(0, 12);
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((d, i) => {
        const pct = Math.max((d.value / total) * 100, 5);
        return (
          <div
            key={i}
            className="rounded-sm flex items-center justify-center text-[10px] text-white font-medium overflow-hidden"
            style={{ background: PALETTE[i % PALETTE.length], width: `${pct}%`, minWidth: "3rem", height: "3rem", flexGrow: d.value }}
            title={`${d.key}: ${d.value.toLocaleString()}`}
          >
            <span className="truncate px-1">{d.key || "(空)"}</span>
          </div>
        );
      })}
    </div>
  );
}

export function FunnelChart({ data }: { data: KvData }) {
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const max = sorted[0]?.value || 1;
  return (
    <div className="space-y-1 max-w-md mx-auto">
      {sorted.slice(0, 8).map((d, i) => {
        const pct = (d.value / max) * 100;
        return (
          <div key={i} className="flex flex-col items-center gap-0.5">
            <div className="rounded-sm h-6 flex items-center justify-center text-[10px] text-white font-medium" style={{ width: `${pct}%`, minWidth: "3rem", background: PALETTE[i % PALETTE.length] }}>
              {d.value.toLocaleString()}
            </div>
            <span className="text-[10px] text-muted-foreground">{d.key || "(空)"}</span>
          </div>
        );
      })}
    </div>
  );
}

export function KpiCard({ data }: { data: KvData }) {
  const d = data[0];
  if (!d) return <p className="text-xs text-muted-foreground">データがありません。</p>;
  return (
    <div className="text-center py-4">
      <div className="text-4xl font-bold tracking-tight">{d.value.toLocaleString()}</div>
      <div className="text-sm text-muted-foreground mt-1">{d.key}</div>
    </div>
  );
}

export function StackedChart({ data, seriesKeys }: { data: { key: string; series: string; value: number }[]; seriesKeys: string[] }) {
  if (data.length === 0) return <p className="text-xs text-muted-foreground">集計結果がありません。</p>;
  const keys = [...new Set(data.map((d) => d.key))];
  const totals = keys.map((k) => data.filter((d) => d.key === k).reduce((s, d) => s + d.value, 0));
  const max = Math.max(...totals, 1);
  return (
    <div className="space-y-2">
      {keys.slice(0, 12).map((k) => {
        const items = data.filter((d) => d.key === k);
        const total = items.reduce((s, d) => s + d.value, 0);
        return (
          <div key={k} className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 truncate text-muted-foreground" title={k}>{k || "(空)"}</span>
            <div className="flex-1 bg-muted rounded-sm h-5 overflow-hidden flex">
              {items.map((d) => {
                const si = seriesKeys.indexOf(d.series);
                return <div key={d.series} className="h-full" style={{ width: `${(d.value / max) * 100}%`, background: PALETTE[si % PALETTE.length] }} />;
              })}
            </div>
            <span className="w-14 shrink-0 text-right font-medium">{total.toLocaleString()}</span>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-3 text-xs mt-1">
        {seriesKeys.slice(0, 8).map((s, i) => (
          <span key={s} className="flex items-center gap-1">
            <span className="size-2.5 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="text-muted-foreground">{s || "(空)"}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
