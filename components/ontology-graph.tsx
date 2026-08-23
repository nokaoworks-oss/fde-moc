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
import { Database, GitFork, Box } from "lucide-react";
import type { OntologyRegistry } from "@/lib/ontology/schema";
import {
  loadPos,
  savePos,
  layoutNodes,
  nodeStyle,
  KIND_COLORS,
  useGraphContextMenu,
  ContextMenuLink,
  GraphLegend,
  type GraphNodeKind,
} from "@/components/graph-parts";

type OntNodeKind = "dataset" | "pipeline" | "object";

const POS_KEY = "ontology-graph-pos-v3";

function kindIcon(kind: OntNodeKind) {
  switch (kind) {
    case "dataset": return <Database className="size-4" />;
    case "pipeline": return <GitFork className="size-4" />;
    case "object": return <Box className="size-4" />;
  }
}

export function OntologyGraph({ selectedType }: { selectedType?: string }) {
  const router = useRouter();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const { ctx, menuRef, onNodeContextMenu, onPaneClick, go } =
    useGraphContextMenu<OntNodeKind>();

  useEffect(() => {
    Promise.all([
      fetch("/api/registry").then((r) => r.json()),
      fetch("/api/datasets").then((r) => r.json()).catch(() => ({ datasets: [] })),
    ])
      .then(([reg, dsRes]: [OntologyRegistry, { datasets: { id: string; name: string }[] }]) => {
        const saved = loadPos(POS_KEY);
        const dsNameMap = new Map((dsRes.datasets ?? []).map((d) => [d.id, d.name]));

        const lnodes: { id: string; depth: number; label: string; kind: OntNodeKind }[] = [];
        const ledges: { id: string; from: string; to: string }[] = [];

        const dsIds = new Set<string>();
        const objPipelines = reg.pipelines.filter((p) => p.kind === "objectify");
        for (const p of objPipelines) dsIds.add(p.source);

        for (const dsId of dsIds)
          lnodes.push({ id: `ds:${dsId}`, depth: 0, label: dsNameMap.get(dsId) ?? dsId, kind: "dataset" });

        for (const p of objPipelines) {
          lnodes.push({ id: `pl:${p.id}`, depth: 1, label: p.label, kind: "pipeline" });
          ledges.push({ id: `e:${p.id}:src`, from: `ds:${p.source}`, to: `pl:${p.id}` });
          ledges.push({ id: `e:${p.id}:tgt`, from: `pl:${p.id}`, to: `obj:${p.target}` });
        }

        for (const o of reg.objects)
          lnodes.push({ id: `obj:${o.type}`, depth: 2, label: o.label, kind: "object" });

        for (const o of reg.objects)
          for (const l of o.links)
            if (reg.objects.some((x) => x.type === l.to))
              ledges.push({ id: `lk:${o.type}:${l.name}`, from: `obj:${l.to}`, to: `obj:${o.type}` });

        const autoPos = layoutNodes(lnodes, ledges, { originX: 40, originY: 30 });

        setNodes(
          lnodes.map((n) => ({
            id: n.id,
            position: saved[n.id] ?? autoPos[n.id] ?? { x: 0, y: 0 },
            data: { label: n.label, kind: n.kind },
            sourcePosition: Position.Right,
            targetPosition: Position.Left,
            style: nodeStyle(n.kind, { active: n.id === `obj:${selectedType}`, width: 150 }),
          })),
        );

        setEdges(
          ledges.map((e) => ({
            id: e.id,
            source: e.from,
            target: e.to,
            style: { stroke: "var(--border)" },
            markerEnd: { type: MarkerType.ArrowClosed, color: "var(--border)" },
          })),
        );
      });
  }, [selectedType, setNodes, setEdges]);

  return (
    <div className="relative h-[360px] rounded-lg border overflow-hidden">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={() => setNodes((nds) => (savePos(POS_KEY, nds), nds))}
        onNodeContextMenu={onNodeContextMenu}
        onPaneClick={onPaneClick}
        onNodeClick={(_, n) => {
          const kind = (n.data as { kind: OntNodeKind }).kind;
          if (kind === "object") router.push(`/ontology?type=${n.id.replace(/^obj:/, "")}`);
        }}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background color="var(--border)" gap={16} />
        <Controls showInteractive={false} />
      </ReactFlow>

      {ctx && (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-[200px] rounded-md border bg-popover shadow-lg py-1"
          style={{ top: ctx.y, left: ctx.x }}
        >
          <div className="flex items-center gap-2 px-3 py-1.5 border-b mb-1">
            {kindIcon(ctx.kind)}
            <span className="text-sm font-medium truncate">{ctx.label}</span>
          </div>
          <div className="px-3 pb-1 text-[11px] text-muted-foreground">
            {KIND_COLORS[ctx.kind].label}
          </div>

          {ctx.kind === "object" && (
            <ContextMenuLink label="オントロジーを開く" onClick={() => go(`/ontology/${ctx.nodeId.replace(/^obj:/, "")}`)} />
          )}
          {ctx.kind === "pipeline" && (
            <ContextMenuLink label="パイプラインを開く" onClick={() => go("/pipelines")} />
          )}
          {ctx.kind === "dataset" && (
            <ContextMenuLink label="データセットを開く" onClick={() => go("/datasets")} />
          )}
        </div>
      )}

      <GraphLegend kinds={["dataset", "pipeline", "object"]} />
    </div>
  );
}
