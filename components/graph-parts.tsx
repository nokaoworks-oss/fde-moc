"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  GitFork,
  LayoutDashboard,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Node } from "@xyflow/react";

export function loadPos(key: string): Record<string, { x: number; y: number }> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
}

export function savePos(key: string, nodes: Node[]) {
  const map = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
  localStorage.setItem(key, JSON.stringify(map));
}

export type GraphNodeKind =
  | "dataset"
  | "derived"
  | "pipeline"
  | "object"
  | "dashboard"
  | "app";

export const KIND_COLORS: Record<
  GraphNodeKind,
  { bg: string; border: string; label: string }
> = {
  dataset: { bg: "#c3dcf7", border: "#8fc6ee", label: "取り込みデータセット" },
  derived: { bg: "#dfe9f8", border: "#aec7e4", label: "パイプライン生成データセット" },
  pipeline: { bg: "#d4cdee", border: "#b7b1e2", label: "パイプライン" },
  object: { bg: "#f9d4e3", border: "#f7bed3", label: "オントロジー" },
  dashboard: { bg: "#ecd7ee", border: "#cfa9d6", label: "業務アプリ" },
  app: { bg: "#ecd7ee", border: "#cfa9d6", label: "業務アプリ部品" },
};

export const KIND_ICON: Record<GraphNodeKind, LucideIcon> = {
  dataset: Database,
  derived: GitFork,
  pipeline: GitFork,
  object: Box,
  dashboard: LayoutDashboard,
  app: Zap,
};

export function nodeStyle(
  kind: GraphNodeKind,
  opts?: { active?: boolean; width?: number },
): React.CSSProperties {
  const c = KIND_COLORS[kind];
  return {
    background: c.bg,
    color: "var(--foreground)",
    border: `${opts?.active ? "2" : "1"}px solid ${opts?.active ? "var(--primary)" : c.border}`,
    borderRadius: 8,
    fontSize: 11,
    padding: "6px 10px",
    width: opts?.width ?? 160,
  };
}

export type LayoutNode = { id: string; depth: number };
export type LayoutEdge = { from: string; to: string };

export function depthsOf(
  ids: string[],
  edges: LayoutEdge[],
): Record<string, number> {
  const parents = new Map<string, string[]>();
  for (const e of edges) parents.set(e.to, [...(parents.get(e.to) ?? []), e.from]);

  const depth: Record<string, number> = {};
  const visiting = new Set<string>();
  const walk = (id: string): number => {
    if (depth[id] !== undefined) return depth[id];
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const ps = (parents.get(id) ?? []).filter((p) => ids.includes(p));
    const d = ps.length === 0 ? 0 : Math.max(...ps.map(walk)) + 1;
    visiting.delete(id);
    depth[id] = d;
    return d;
  };
  for (const id of ids) walk(id);
  return depth;
}

const CURVATURE = 0.25;

function curveBand(
  from: { x: number; y: number },
  to: { x: number; y: number },
  xFrom: number,
  xTo: number,
  nodeW: number,
  nodeH: number,
): [number, number] | null {
  const p0 = { x: from.x + nodeW, y: from.y + nodeH / 2 };
  const p3 = { x: to.x, y: to.y + nodeH / 2 };
  const c = Math.abs(p3.x - p0.x) * CURVATURE;
  const at = (t: number, a: number, b: number, cc: number, d: number) => {
    const u = 1 - t;
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * cc + t * t * t * d;
  };
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= 2000; i++) {
    const t = i / 2000;
    const x = at(t, p0.x, p0.x + c, p3.x - c, p3.x);
    if (x < xFrom || x > xTo) continue;
    const y = at(t, p0.y, p0.y, p3.y, p3.y);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return lo === Infinity ? null : [lo, hi];
}

export function layoutNodes(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  opts?: {
    colGap?: number;
    rowGap?: number;
    originX?: number;
    originY?: number;
    nodeWidth?: number;
    nodeHeight?: number;
  },
): Record<string, { x: number; y: number }> {
  const colGap = opts?.colGap ?? 220;
  const rowGap = opts?.rowGap ?? 80;
  const originX = opts?.originX ?? 10;
  const originY = opts?.originY ?? 10;
  const nodeW = opts?.nodeWidth ?? 160;
  const nodeH = opts?.nodeHeight ?? Math.min(rowGap / 2, 48);

  const incoming = new Map<string, string[]>();
  for (const e of edges) {
    const list = incoming.get(e.to) ?? [];
    list.push(e.from);
    incoming.set(e.to, list);
  }

  const cols = new Map<number, LayoutNode[]>();
  for (const n of nodes) {
    const list = cols.get(n.depth) ?? [];
    list.push(n);
    cols.set(n.depth, list);
  }
  const depths = [...cols.keys()].sort((a, b) => a - b);
  const depthOf = new Map(nodes.map((n) => [n.id, n.depth]));

  const xOf = (depth: number) => depth * colGap + originX;

  const longEdges = edges.filter((e) => {
    const a = depthOf.get(e.from);
    const b = depthOf.get(e.to);
    return a !== undefined && b !== undefined && b - a > 1;
  });

  const placeAll = (
    bands: Map<number, [number, number][]>,
  ): Record<string, { x: number; y: number }> => {
    const pos: Record<string, { x: number; y: number }> = {};
    for (const dep of depths) {
      const col = cols.get(dep)!;
      const scored = col.map((n) => {
        const srcs = (incoming.get(n.id) ?? []).map((id) => pos[id]).filter(Boolean);
        const avgY =
          srcs.length > 0 ? srcs.reduce((s, p) => s + p.y, 0) / srcs.length : null;
        return { node: n, avgY };
      });
      const withY = scored.filter((s) => s.avgY !== null).sort((a, b) => a.avgY! - b.avgY!);
      const sorted = [...withY, ...scored.filter((s) => s.avgY === null)];

      const avoid = (bands.get(dep) ?? []).slice().sort((a, b) => a[0] - b[0]);
      let nextY = originY;
      for (const { node: n, avgY } of sorted) {
        let y = avgY !== null ? Math.max(avgY, nextY) : nextY;
        for (let guard = 0; guard < avoid.length + 1; guard++) {
          const hit = avoid.find(([lo, hi]) => y < hi && lo < y + nodeH);
          if (!hit) break;
          y = hit[1] + rowGap - nodeH;
        }
        pos[n.id] = { x: xOf(n.depth), y };
        nextY = y + rowGap;
      }
    }
    return pos;
  };

  let pos = placeAll(new Map());
  if (longEdges.length === 0) return pos;

  const push = (bands: Map<number, [number, number][]>) => {
    const moved: Record<string, { x: number; y: number }> = {};
    for (const dep of depths) {
      const col = cols.get(dep)!.slice().sort((a, b) => pos[a.id].y - pos[b.id].y);
      const avoid = (bands.get(dep) ?? []).slice().sort((a, b) => a[0] - b[0]);
      let nextY = originY;
      for (const n of col) {
        let y = Math.max(pos[n.id].y, nextY);
        for (let guard = 0; guard <= avoid.length; guard++) {
          const hit = avoid.find(([lo, hi]) => y < hi && lo < y + nodeH);
          if (!hit) break;
          y = hit[1] + (rowGap - nodeH);
        }
        moved[n.id] = { x: xOf(n.depth), y };
        nextY = y + rowGap;
      }
    }
    return moved;
  };

  for (let round = 0; round < 2; round++) {
    const bands = new Map<number, [number, number][]>();
    for (const e of longEdges) {
      const a = depthOf.get(e.from)!;
      const b = depthOf.get(e.to)!;
      for (let d = a + 1; d < b; d++) {
        const band = curveBand(pos[e.from], pos[e.to], xOf(d), xOf(d) + nodeW, nodeW, nodeH);
        if (band) bands.set(d, [...(bands.get(d) ?? []), band]);
      }
    }
    const next = push(bands);
    const same = Object.keys(next).every((id) => next[id].y === pos[id].y);
    pos = next;
    if (same) break;
  }
  return pos;
}


export type CtxMenuState<K extends string = string> = {
  x: number;
  y: number;
  nodeId: string;
  kind: K;
  label: string;
} | null;

export function useGraphContextMenu<K extends string>() {
  const router = useRouter();
  const [ctx, setCtx] = useState<CtxMenuState<K>>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      event.preventDefault();
      const kind = (node.data as { kind: K }).kind;
      const label = (node.data as { label: string }).label;
      setCtx({ x: event.clientX, y: event.clientY, nodeId: node.id, kind, label });
    },
    [],
  );

  const onPaneClick = useCallback(() => setCtx(null), []);

  useEffect(() => {
    if (!ctx) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as globalThis.Node)) return;
      setCtx(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [ctx]);

  const go = useCallback(
    (href: string) => {
      setCtx(null);
      router.push(href);
    },
    [router],
  );

  return { ctx, setCtx, menuRef, onNodeContextMenu, onPaneClick, go };
}

export function ContextMenuItem({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent text-left"
    >
      <Icon className="size-3.5 text-muted-foreground" />
      {label}
    </button>
  );
}

export function ContextMenuLink({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return <ContextMenuItem icon={ExternalLink} label={label} onClick={onClick} />;
}

export type MenuEntry = {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  separator?: boolean;
};

export function GraphContextMenu({
  ctx,
  menuRef,
  entries,
}: {
  ctx: NonNullable<CtxMenuState<GraphNodeKind>>;
  menuRef: React.RefObject<HTMLDivElement | null>;
  entries: MenuEntry[];
}) {
  const Icon = KIND_ICON[ctx.kind];
  return (
    <div
      ref={menuRef}
      className="fixed z-50 min-w-[200px] rounded-md border bg-popover shadow-lg py-1"
      style={{ top: ctx.y, left: ctx.x }}
    >
      <div className="flex items-center gap-2 px-3 py-1.5 border-b mb-1">
        <Icon className="size-4" />
        <span className="text-sm font-medium truncate">{ctx.label}</span>
      </div>
      <div className="px-3 pb-1 text-[11px] text-muted-foreground">{KIND_COLORS[ctx.kind].label}</div>
      {entries.map((e) => (
        <Fragment key={e.label}>
          {e.separator && <div className="border-t my-1" />}
          <ContextMenuItem icon={e.icon} label={e.label} onClick={e.onClick} />
        </Fragment>
      ))}
    </div>
  );
}

export function GraphLegend({
  kinds,
  labels,
  counts,
  className,
}: {
  kinds: readonly GraphNodeKind[];
  labels?: Partial<Record<GraphNodeKind, string>>;
  counts?: Partial<Record<GraphNodeKind, number>>;
  className?: string;
}) {
  return (
    <div
      className={
        "absolute top-2 right-2 z-10 rounded-md border bg-card/95 backdrop-blur px-2.5 py-1.5 shadow-sm " +
        (className ?? "")
      }
    >
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {kinds.map((k) => (
          <div key={k} className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
            <span
              className="inline-block size-3 rounded-sm border shrink-0"
              style={{
                background: KIND_COLORS[k].bg,
                borderColor: KIND_COLORS[k].border,
              }}
            />
            <span className="text-muted-foreground">{labels?.[k] ?? KIND_COLORS[k].label}</span>
            {counts?.[k] !== undefined && (
              <span className="text-muted-foreground/70">({counts[k]})</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export type Swatch = { key: string; bg: string; border: string; label: string; count?: number };

export function GraphKeyPanel({
  top,
  kinds,
  labels,
  counts,
  swatches,
  note,
}: {
  top?: React.ReactNode;
  kinds?: readonly GraphNodeKind[];
  labels?: Partial<Record<GraphNodeKind, string>>;
  counts?: Partial<Record<GraphNodeKind, number>>;
  swatches?: Swatch[];
  note?: React.ReactNode;
}) {
  return (
    <div className="absolute top-3 right-3 z-10 w-[280px] rounded-md border bg-card/95 backdrop-blur px-2.5 py-2 space-y-1.5 text-[11px] shadow-sm">
      {top}
      {swatches ? (
        swatches.map((sw) => (
          <div key={sw.key} className="flex items-center gap-1.5">
            <span
              className="inline-block size-3 rounded-sm shrink-0"
              style={{ background: sw.bg, border: `1px solid ${sw.border}` }}
            />
            <span className="text-muted-foreground">{sw.label}</span>
            {sw.count !== undefined && <span className="text-muted-foreground/70">({sw.count})</span>}
          </div>
        ))
      ) : (
        <GraphLegend
          kinds={kinds ?? []}
          labels={labels}
          counts={counts}
          className="static border-0 bg-transparent p-0 shadow-none"
        />
      )}
      {note && <div className="text-muted-foreground">{note}</div>}
    </div>
  );
}

export type ToolButton = {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  title?: string;
};

export const TOOL_BTN =
  "flex flex-col items-center justify-center gap-1 px-2.5 py-1 rounded transition-colors hover:bg-accent/70 text-foreground disabled:opacity-40 disabled:cursor-not-allowed";

export const TOOL_BTN_LABEL = "text-[10px] leading-none text-muted-foreground whitespace-nowrap";

export type ToolCustom = { key: string; custom: React.ReactNode };

export function GraphToolbar({
  groups,
  right,
}: {
  groups: (ToolButton | ToolCustom)[][];
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-stretch gap-1 rounded-md border bg-muted/40 px-2 py-1">
      {groups.map((g, gi) => (
        <Fragment key={gi}>
          {gi > 0 && <span className="w-px bg-border mx-1.5 my-1" />}
          {g.map((b) =>
            "custom" in b ? (
              <Fragment key={b.key}>{b.custom}</Fragment>
            ) : (
              <button
                key={b.label}
                onClick={b.onClick}
                disabled={b.disabled}
                title={b.title ?? b.label}
                className={`${TOOL_BTN} ${b.active ? "bg-accent" : ""}`}
              >
                <b.icon className="size-4" />
                <span className={TOOL_BTN_LABEL}>{b.label}</span>
              </button>
            ),
          )}
        </Fragment>
      ))}
      {right && <div className="ml-auto flex items-center gap-2 pl-2">{right}</div>}
    </div>
  );
}

export function GraphNodeCard({
  icon: Icon,
  title,
  meta,
  bg,
  border,
  selected,
  tag,
  badge,
  badgeTitle,
  onLeft,
  onRight,
  leftOpen,
  rightOpen,
  width,
}: {
  icon?: LucideIcon;
  title: string;
  meta?: string;
  bg: string;
  border: string;
  selected?: boolean;
  tag?: string;
  badge?: number;
  badgeTitle?: string;
  onLeft?: () => void;
  onRight?: () => void;
  leftOpen?: boolean;
  rightOpen?: boolean;
  width?: number;
}) {
  const chevron = (dir: "left" | "right") => {
    const open = dir === "left" ? leftOpen : rightOpen;
    const C = dir === "left" ? ChevronLeft : ChevronRight;
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          (dir === "left" ? onLeft : onRight)?.();
        }}
        title={`${dir === "left" ? "上流" : "下流"}を${open ? "折りたたむ" : "展開する"}`}
        className={`shrink-0 transition-opacity hover:opacity-100 ${open ? "opacity-45" : "opacity-100 font-bold"}`}
      >
        <C className="size-3" />
      </button>
    );
  };

  return (
    <div
      style={{
        background: bg,
        borderColor: selected ? "var(--primary)" : border,
        borderWidth: selected ? 2 : 1,
        width,
      }}
      className="relative rounded-[3px] border text-[11px] leading-tight shadow-sm overflow-hidden"
    >
      {badge !== undefined && badge > 0 && (
        <span
          className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[9px] leading-4 text-center z-10"
          title={badgeTitle}
        >
          {badge}
        </span>
      )}
      <div className="flex items-center gap-1 px-1.5 py-1">
        {onLeft ? chevron("left") : null}
        {Icon && <Icon className="size-3 shrink-0 opacity-70" />}
        <span className="flex-1 truncate text-center" title={title}>
          {title}
        </span>
        {tag && (
          <span className="shrink-0 rounded bg-primary px-1 text-[9px] text-primary-foreground">{tag}</span>
        )}
        {onRight ? chevron("right") : null}
      </div>
      {meta !== undefined && (
        <div
          className="px-1.5 py-0.5 text-[9px] text-muted-foreground border-t truncate"
          style={{ borderColor: border, background: "color-mix(in srgb, var(--card) 70%, transparent)" }}
        >
          {meta}
        </div>
      )}
    </div>
  );
}
