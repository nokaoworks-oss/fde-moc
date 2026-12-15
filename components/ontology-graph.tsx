"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Position, useNodesState, useEdgesState, type Node, type Edge } from "@xyflow/react";
import { ExternalLink } from "lucide-react";
import {
  loadPos,
  savePos,
  layoutNodes,
  useGraphContextMenu,
  GraphContextMenu,
  GraphKeyPanel,
} from "@/components/graph-parts";
import {
  GraphFlow,
  flowEdge,
  flowNodeTypes,
  useGraphCollapse,
  CollapseContext,
  GRAPH_FRAME,
  type FlowData,
} from "@/components/graph-flow";
import { COMPACT_GRAPH_HEIGHT } from "@/components/deferred-graph";
import { relationGraph, type RelObject } from "@/lib/ontology/relations";
import { tableSizeText } from "@/lib/format";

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
  const sizeOf = useMemo(() => new Map(objects.map((o) => [`obj:${o.type}`, o.size])), [objects]);
  const ids = useMemo(() => graph?.nodes.map((n) => n.id) ?? [], [graph]);
  const links = useMemo(() => graph?.edges.map((e) => ({ from: e.from, to: e.to })) ?? [], [graph]);
  const { hidden, toggle, marks } = useGraphCollapse(ids, links);

  const posKey = graph ? `ontology-relations-pos:${graph.selected.type}` : "";

  useEffect(() => {
    if (!graph) {
      setNodes([]);
      setEdges([]);
      return;
    }
    const shown = graph.nodes.filter((n) => !hidden.has(n.id));
    const shownEdges = graph.edges.filter((e) => !hidden.has(e.from) && !hidden.has(e.to));
    const saved = loadPos(posKey);
    const autoPos = layoutNodes(shown, shownEdges, { originX: 40, originY: 30 });

    setNodes(
      shown.map((n) => ({
        id: n.id,
        type: "flow" as const,
        position: saved[n.id] ?? autoPos[n.id] ?? { x: 0, y: 0 },
        data: {
          kind: "object",
          label: n.label,
          meta: sizeOf.get(n.id) ? tableSizeText(sizeOf.get(n.id)!.rows, sizeOf.get(n.id)!.columns) : undefined,
          active: n.id === `obj:${graph.selected.type}`,
          ...marks(n.id),
        } satisfies FlowData,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
      })),
    );
    setEdges(shownEdges.map((e) => flowEdge({ id: e.id, from: e.from, to: e.to, label: e.label })));
  }, [graph, posKey, hidden, marks, sizeOf, setNodes, setEdges]);

  return (
    <div className={`${GRAPH_FRAME} ${COMPACT_GRAPH_HEIGHT}`}>
      <CollapseContext.Provider value={toggle}>
        <GraphFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={flowNodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={() => setNodes((nds) => (posKey ? (savePos(posKey, nds), nds) : nds))}
          onNodeContextMenu={onNodeContextMenu}
          onPaneClick={onPaneClick}
          onNodeClick={(_, n) => router.push(`/ontology?type=${n.id.replace(/^obj:/, "")}`)}
          fitView
        />
      </CollapseContext.Provider>

      {ctx && (
        <GraphContextMenu
          ctx={ctx}
          menuRef={menuRef}
          entries={[
            { icon: ExternalLink, label: "この型を開く", onClick: () => go(`/ontology/${ctx.nodeId.replace(/^obj:/, "")}`) },
            { icon: ExternalLink, label: "データ来歴で見る", onClick: () => go("/lineage") },
          ]}
        />
      )}

      <GraphKeyPanel
        kinds={["object"]}
        counts={{ object: graph?.nodes.length ?? 0 }}
        note={
          graph && graph.edges.length > 0
            ? "矢印は 参照する型 → 参照される型"
            : "ほかの型とのつながりはまだありません"
        }
      />
    </div>
  );
}
