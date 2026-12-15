"use client";

import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type NodeProps,
  type ReactFlowProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { KIND_COLORS, KIND_ICON, GraphNodeCard, type GraphNodeKind } from "@/components/graph-parts";
import { buildAdjacency, computeHiddenNodes, toggled, type Link } from "@/lib/graph/collapse";
import type { LucideIcon } from "lucide-react";

export const GRAPH_FRAME = "relative rounded-lg border overflow-hidden";

export function GraphFlow({ children, ...props }: ReactFlowProps) {
  return (
    <ReactFlow proOptions={{ hideAttribution: true }} fitViewOptions={{ maxZoom: 1 }} {...props}>
      <Background color="var(--border)" gap={16} />
      <Controls showInteractive={false} />
      {children}
    </ReactFlow>
  );
}

export function flowEdge(e: {
  id: string;
  from: string;
  to: string;
  label?: string;
  animated?: boolean;
  targetHandle?: string;
}): Edge {
  return {
    id: e.id,
    source: e.from,
    target: e.to,
    targetHandle: e.targetHandle,
    label: e.label,
    animated: e.animated,
    labelStyle: { fill: "var(--muted-foreground)", fontSize: 9 },
    labelBgStyle: { fill: "var(--card)" },
    labelBgPadding: [4, 2] as [number, number],
    style: { stroke: "var(--border)" },
    markerEnd: { type: MarkerType.ArrowClosed, color: "var(--border)" },
  };
}

export type TargetPort = { id?: string; top?: number };

export function FlowNode({
  kind,
  title,
  meta,
  icon,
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
  width = 160,
  targets = [{}],
  source = true,
  connectable = false,
}: {
  kind: GraphNodeKind;
  title: string;
  meta?: string;
  icon?: LucideIcon;
  bg?: string;
  border?: string;
  selected?: boolean;
  tag?: string;
  badge?: number;
  badgeTitle?: string;
  onLeft?: () => void;
  onRight?: () => void;
  leftOpen?: boolean;
  rightOpen?: boolean;
  width?: number;
  targets?: TargetPort[];
  source?: boolean;
  connectable?: boolean;
}) {
  const c = KIND_COLORS[kind];
  const Icon = icon ?? KIND_ICON[kind];
  const portStyle = connectable ? undefined : { opacity: 0 };
  return (
    <>
      {targets.map((t, i) => (
        <Handle
          key={t.id ?? i}
          type="target"
          id={t.id}
          position={Position.Left}
          isConnectable={connectable}
          style={{ ...portStyle, ...(t.top !== undefined ? { top: t.top } : {}) }}
        />
      ))}
      <GraphNodeCard
        icon={Icon}
        title={title}
        meta={meta}
        bg={bg ?? c.bg}
        border={border ?? c.border}
        selected={selected}
        tag={tag}
        badge={badge}
        badgeTitle={badgeTitle}
        onLeft={onLeft}
        onRight={onRight}
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        width={width}
      />
      {source && (
        <Handle type="source" position={Position.Right} isConnectable={connectable} style={portStyle} />
      )}
    </>
  );
}

export const CollapseContext = createContext<(id: string, dir: "left" | "right") => void>(() => {});

export function useGraphCollapse(ids: string[], edges: Link[]) {
  const [explicit, setExplicit] = useState<Set<string>>(new Set());
  const adj = useMemo(() => buildAdjacency(edges), [edges]);
  const hidden = useMemo(
    () => (explicit.size === 0 ? new Set<string>() : computeHiddenNodes(new Set(ids), edges, explicit)),
    [ids, edges, explicit],
  );
  const toggle = useCallback(
    (id: string, dir: "left" | "right") => setExplicit((prev) => toggled(prev, adj, id, dir)),
    [adj],
  );
  const reset = useCallback(() => setExplicit(new Set()), []);
  const marks = useCallback(
    (id: string) => ({
      hasUp: adj.upSet.has(id),
      hasDown: adj.downSet.has(id),
      cLeft: (adj.upstream.get(id) ?? []).some((n) => explicit.has(n)),
      cRight: (adj.downstream.get(id) ?? []).some((n) => explicit.has(n)),
    }),
    [adj, explicit],
  );
  return { hidden, toggle, reset, marks };
}

export type FlowData = {
  kind: GraphNodeKind;
  label: string;
  meta?: string;
  icon?: LucideIcon;
  tag?: string;
  active?: boolean;
  targets?: TargetPort[];
  connectable?: boolean;
  hasUp?: boolean;
  hasDown?: boolean;
  cLeft?: boolean;
  cRight?: boolean;
};

export function FlowGraphNode({ id, data, selected }: NodeProps) {
  const d = data as FlowData;
  const toggle = useContext(CollapseContext);
  return (
    <FlowNode
      kind={d.kind}
      title={d.label}
      meta={d.meta}
      icon={d.icon}
      tag={d.tag}
      selected={selected || d.active}
      targets={d.targets}
      connectable={d.connectable}
      onLeft={d.hasUp ? () => toggle(id, "left") : undefined}
      onRight={d.hasDown ? () => toggle(id, "right") : undefined}
      leftOpen={!d.cLeft}
      rightOpen={!d.cRight}
    />
  );
}

export const flowNodeTypes = { flow: FlowGraphNode };
