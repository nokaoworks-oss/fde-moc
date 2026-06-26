"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  ReactFlow,
  Background,
  Controls,
  Position,
  MarkerType,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { OntologyRegistry, ObjectDef } from "@/lib/ontology/schema";

const POS_KEY = "ontology-graph-pos-v2";

function loadPos(): Record<string, { x: number; y: number }> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(POS_KEY) || "{}");
  } catch {
    return {};
  }
}
function savePos(nodes: Node[]) {
  const map = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
  localStorage.setItem(POS_KEY, JSON.stringify(map));
}

/**
 * 各オブジェクトの「列（レイヤー）」を、参照先（上流）の列+1 として算出。
 * これで上流データが左、下流が右に並び、業務/データの流れが左→右に読める。
 */
function computeLayers(objects: ObjectDef[]): Map<string, number> {
  const byType = new Map(objects.map((o) => [o.type, o]));
  const layer = new Map<string, number>();
  const visit = (t: string, stack: Set<string>): number => {
    if (layer.has(t)) return layer.get(t)!;
    if (stack.has(t)) return 0; // 循環ガード
    stack.add(t);
    const targets = byType.get(t)?.links.map((l) => l.to) ?? [];
    const v = targets.length === 0 ? 0 : 1 + Math.max(...targets.map((x) => visit(x, stack)));
    stack.delete(t);
    layer.set(t, v);
    return v;
  };
  objects.forEach((o) => visit(o.type, new Set()));
  return layer;
}

const nodeStyle = (active: boolean): React.CSSProperties => ({
  background: "var(--card)",
  color: "var(--foreground)",
  border: `1px solid ${active ? "var(--primary)" : "var(--border)"}`,
  borderRadius: 8,
  fontSize: 12,
  padding: "6px 12px",
  width: 150,
});

export function OntologyGraph({ selectedType }: { selectedType?: string }) {
  const router = useRouter();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => r.json())
      .then((reg: OntologyRegistry) => {
        const saved = loadPos();
        const layer = computeLayers(reg.objects);
        const perLayer = new Map<number, number>();
        setNodes(
          reg.objects.map((o) => {
            const lz = layer.get(o.type) ?? 0;
            const idx = perLayer.get(lz) ?? 0;
            perLayer.set(lz, idx + 1);
            return {
              id: o.type,
              position: saved[o.type] ?? { x: lz * 250 + 40, y: idx * 100 + 30 },
              data: { label: o.label },
              sourcePosition: Position.Right,
              targetPosition: Position.Left,
              style: nodeStyle(o.type === selectedType),
            };
          }),
        );
        // 矢印は「上流(参照先)→下流」＝データの流れる向き（左→右）で描く
        setEdges(
          reg.objects.flatMap((o) =>
            o.links.map((l) => ({
              id: `${o.type}-${l.name}`,
              source: l.to,
              target: o.type,
              label: l.label,
              labelStyle: { fill: "var(--muted-foreground)", fontSize: 10 },
              style: { stroke: "var(--border)" },
              markerEnd: { type: MarkerType.ArrowClosed, color: "var(--border)" },
            })),
          ),
        );
      });
  }, [selectedType, setNodes, setEdges]);

  return (
    <div className="h-[360px] rounded-lg border overflow-hidden">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={() => setNodes((nds) => (savePos(nds), nds))}
        fitView
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => router.push(`/ontology?type=${n.id}`)}
      >
        <Background color="var(--border)" gap={16} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
