"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { OntologyRegistry } from "@/lib/ontology/schema";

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
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => r.json())
      .then((reg: OntologyRegistry) => {
        setNodes(
          reg.objects.map((o, i) => ({
            id: o.type,
            position: { x: (i % 4) * 210 + 30, y: Math.floor(i / 4) * 130 + 20 },
            data: { label: o.label },
            style: nodeStyle(o.type === selectedType),
          })),
        );
        setEdges(
          reg.objects.flatMap((o) =>
            o.links.map((l) => ({
              id: `${o.type}-${l.name}`,
              source: o.type,
              target: l.to,
              label: l.label,
              labelStyle: { fill: "var(--muted-foreground)", fontSize: 10 },
              style: { stroke: "var(--border)" },
            })),
          ),
        );
      });
  }, [selectedType]);

  return (
    <div className="h-[360px] rounded-lg border overflow-hidden">
      <ReactFlow
        nodes={nodes}
        edges={edges}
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
