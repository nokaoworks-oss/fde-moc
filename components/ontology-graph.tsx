"use client";

import { useEffect, useMemo } from "react";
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
import { Box } from "lucide-react";
import {
  loadPos,
  savePos,
  layoutNodes,
  nodeStyle,
  useGraphContextMenu,
  ContextMenuLink,
} from "@/components/graph-parts";
import { COMPACT_GRAPH_HEIGHT } from "@/components/deferred-graph";
import { relationGraph, type RelObject } from "@/lib/ontology/relations";

/**
 * 選択中のオントロジー型と、その **ひとつ隣** を描く。
 * どの型とどの型がつながっているかの判定は lib/ontology/relations（純関数・テスト同梱）。
 * ここは置き場所と見た目だけを決める。
 */
export function OntologyGraph({
  objects,
  selectedType,
}: {
  objects: RelObject[];
  selectedType?: string;
}) {
  const router = useRouter();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const { ctx, menuRef, onNodeContextMenu, onPaneClick, go } = useGraphContextMenu<"object">();

  const graph = useMemo(() => relationGraph(objects, selectedType), [objects, selectedType]);

  // 位置は型ごとに覚える。選んだ型で列が変わるので、1 つの鍵で覚えると
  // 別の型に移ったときに自動レイアウトと食い違う。
  const posKey = graph ? `ontology-relations-pos:${graph.selected.type}` : "";

  useEffect(() => {
    if (!graph) {
      setNodes([]);
      setEdges([]);
      return;
    }
    const saved = loadPos(posKey);
    const autoPos = layoutNodes(graph.nodes, graph.edges, { originX: 40, originY: 30 });

    setNodes(
      graph.nodes.map((n) => ({
        id: n.id,
        position: saved[n.id] ?? autoPos[n.id] ?? { x: 0, y: 0 },
        data: { label: n.label, kind: "object" },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        style: nodeStyle("object", {
          active: n.id === `obj:${graph.selected.type}`,
          width: 150,
        }),
      })),
    );

    setEdges(
      graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        label: e.label,
        labelStyle: { fontSize: 10, fill: "var(--muted-foreground)" },
        labelBgStyle: { fill: "var(--card)" },
        labelBgPadding: [4, 2] as [number, number],
        style: { stroke: "var(--border)" },
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--border)" },
      })),
    );
  }, [graph, posKey, setNodes, setEdges]);

  return (
    <div className={`relative ${COMPACT_GRAPH_HEIGHT} rounded-lg border overflow-hidden`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={() => setNodes((nds) => (posKey ? (savePos(posKey, nds), nds) : nds))}
        onNodeContextMenu={onNodeContextMenu}
        onPaneClick={onPaneClick}
        onNodeClick={(_, n) => router.push(`/ontology?type=${n.id.replace(/^obj:/, "")}`)}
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
            <Box className="size-4" />
            <span className="text-sm font-medium truncate">{ctx.label}</span>
          </div>
          <ContextMenuLink
            label="この型を開く"
            onClick={() => go(`/ontology/${ctx.nodeId.replace(/^obj:/, "")}`)}
          />
          <ContextMenuLink label="データ来歴で見る" onClick={() => go("/lineage")} />
        </div>
      )}

      <div className="absolute top-2 right-2 z-10 rounded-md border bg-card/95 backdrop-blur px-2.5 py-1.5 shadow-sm text-[11px] text-muted-foreground">
        {graph && graph.edges.length > 0
          ? "矢印は 参照する型 → 参照される型"
          : "ほかの型とのつながりはまだありません"}
      </div>
    </div>
  );
}
