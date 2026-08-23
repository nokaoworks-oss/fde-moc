"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import type { Node } from "@xyflow/react";

/* ---------- 位置の永続化 ---------- */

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

/* ---------- ノード色定義 ---------- */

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
  dataset: { bg: "#ecdcf2", border: "#c9a5d8", label: "取り込みデータセット" },
  derived: { bg: "#fadcd6", border: "#e8a79b", label: "パイプライン生成データセット" },
  pipeline: { bg: "#d0e8f2", border: "#7bb8d4", label: "パイプライン" },
  object: { bg: "#f7ecc0", border: "#d9c36a", label: "オントロジー" },
  dashboard: { bg: "#f2b36b", border: "#d98f3d", label: "ダッシュボード" },
  app: { bg: "#f2b36b", border: "#d98f3d", label: "業務アプリ部品" },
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

/* ---------- 自動レイアウト ---------- */

export type LayoutNode = { id: string; depth: number };
export type LayoutEdge = { from: string; to: string };

export function layoutNodes(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  opts?: { colGap?: number; rowGap?: number; originX?: number; originY?: number },
): Record<string, { x: number; y: number }> {
  const colGap = opts?.colGap ?? 220;
  const rowGap = opts?.rowGap ?? 80;
  const originX = opts?.originX ?? 10;
  const originY = opts?.originY ?? 10;

  const pos: Record<string, { x: number; y: number }> = {};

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

  for (const dep of depths) {
    const col = cols.get(dep)!;
    const scored = col.map((n) => {
      const srcs = (incoming.get(n.id) ?? [])
        .map((id) => pos[id])
        .filter(Boolean);
      const avgY =
        srcs.length > 0
          ? srcs.reduce((s, p) => s + p.y, 0) / srcs.length
          : null;
      return { node: n, avgY };
    });

    const withY = scored
      .filter((s) => s.avgY !== null)
      .sort((a, b) => a.avgY! - b.avgY!);
    const withoutY = scored.filter((s) => s.avgY === null);
    const sorted = [...withY, ...withoutY];

    let nextY = originY;
    for (const { node: n, avgY } of sorted) {
      const y = avgY !== null ? Math.max(avgY, nextY) : nextY;
      pos[n.id] = { x: n.depth * colGap + originX, y };
      nextY = y + rowGap;
    }
  }

  return pos;
}

/* ---------- 右クリックメニュー ---------- */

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

/* ---------- メニュー項目 ---------- */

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

/* ---------- 凡例 ---------- */

export function GraphLegend({
  kinds,
  labels,
  className,
}: {
  kinds: readonly GraphNodeKind[];
  labels?: Partial<Record<GraphNodeKind, string>>;
  className?: string;
}) {
  return (
    <div
      className={
        "absolute top-2 right-2 z-10 rounded-md border bg-card/95 backdrop-blur px-2.5 py-1.5 space-y-1 shadow-sm " +
        (className ?? "")
      }
    >
      {kinds.map((k) => (
        <div key={k} className="flex items-center gap-2 text-[11px]">
          <span
            className="inline-block size-3 rounded-sm border"
            style={{
              background: KIND_COLORS[k].bg,
              borderColor: KIND_COLORS[k].border,
            }}
          />
          {labels?.[k] ?? KIND_COLORS[k].label}
        </div>
      ))}
    </div>
  );
}
