"use client";

import { useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

type LNode = { id: string; label: string; kind: "source" | "object" };
type LEdge = { id: string; from: string; to: string; label?: string };

export function LineageGraph() {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  useEffect(() => {
    fetch("/api/lineage")
      .then((r) => r.json())
      .then((d: { nodes: LNode[]; edges: LEdge[] }) => {
        const sources = d.nodes.filter((n) => n.kind === "source");
        const objects = d.nodes.filter((n) => n.kind === "object");
        const pos: Record<string, { x: number; y: number }> = {};
        sources.forEach((n, i) => (pos[n.id] = { x: 10, y: i * 70 + 10 }));
        objects.forEach(
          (n, i) =>
            (pos[n.id] = { x: 360 + (i % 3) * 200, y: Math.floor(i / 3) * 120 + 10 }),
        );
        setNodes(
          d.nodes.map((n) => ({
            id: n.id,
            position: pos[n.id] ?? { x: 0, y: 0 },
            data: { label: n.label },
            style: {
              background: n.kind === "source" ? "var(--secondary)" : "var(--card)",
              color: "var(--foreground)",
              border: `1px solid ${n.kind === "object" ? "var(--primary)" : "var(--border)"}`,
              borderRadius: 8,
              fontSize: 11,
              padding: "6px 10px",
              width: n.kind === "source" ? 150 : 140,
            },
          })),
        );
        setEdges(
          d.edges.map((e) => ({
            id: e.id,
            source: e.from,
            target: e.to,
            label: e.label,
            animated: e.from.startsWith("src:"),
            labelStyle: { fill: "var(--muted-foreground)", fontSize: 9 },
            style: { stroke: "var(--border)" },
            markerEnd: { type: MarkerType.ArrowClosed, color: "var(--border)" },
          })),
        );
      });
  }, []);

  return (
    <div className="h-[560px] rounded-lg border overflow-hidden">
      <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
        <Background color="var(--border)" gap={16} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
