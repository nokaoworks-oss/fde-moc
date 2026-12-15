"use client";

import { useEffect, useState, useCallback, useRef, useMemo, memo, createContext, useContext } from "react";
import { useRouter } from "next/navigation";
import {
  Position,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Database,
  GitFork,
  Box,
  Save,
  FolderOpen,
  Pencil,
  Trash2,
  Search,
  Plus,
  Minus,
  X,
  Maximize2,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  loadPos,
  savePos,
  layoutNodes,
  KIND_COLORS,
  useGraphContextMenu,
  GraphContextMenu,
  GraphKeyPanel,
  GraphToolbar,
  KIND_ICON,
  type MenuEntry,
  type GraphNodeKind,
} from "@/components/graph-parts";
import { tableSizeText } from "@/lib/format";
import { GraphFlow, FlowNode, CollapseContext, flowEdge, GRAPH_FRAME } from "@/components/graph-flow";
import { buildAdjacency, computeHiddenNodes, toggled, type Adjacency } from "@/lib/graph/collapse";
import { StyledSelect } from "@/components/ui/styled-select";
import { generateId } from "@/lib/utils";

import type { LineageEdge as LEdge, LineageNode as LNode, LineageState } from "@/lib/lineage/types";
import { COLOR_BY_LABEL, LEGENDS, swatchOf, type ColorBy } from "@/lib/lineage/coloring";
type SavedView = { id: string; label: string; nodeIds?: string[] };

const POS_KEY = "lineage-graph-pos-v3";

function navTarget(nodeId: string, kind: GraphNodeKind): { href: string; label: string } | null {
  if (kind === "dataset" || kind === "derived") return { href: "/datasets", label: "データセットを開く" };
  if (kind === "pipeline") return { href: "/pipelines", label: "パイプラインを開く" };
  if (kind === "object") return { href: `/ontology/${nodeId.replace(/^obj:/, "")}`, label: "オントロジーを開く" };
  if (kind === "dashboard") return { href: "/dashboard", label: "業務アプリを開く" };
  return null;
}

function pipelineTarget(kind: GraphNodeKind): { href: string; label: string } | null {
  if (kind === "derived" || kind === "object") return { href: "/pipelines", label: "パイプラインを開く" };
  return null;
}

function relatedTarget(kind: GraphNodeKind): { href: string; label: string } | null {
  if (kind === "app") return { href: "/ontology", label: "オントロジー一覧を開く" };
  return null;
}

function kindIconSmall(kind: GraphNodeKind) {
  const Icon = KIND_ICON[kind];
  return <Icon className="size-3" />;
}

function toFlowEdge(e: LEdge): Edge {
  return flowEdge({ id: e.id, from: e.from, to: e.to, label: e.label, animated: e.id.startsWith("pl:") });
}

const ColorCtx = createContext<ColorBy>("kind");

const LineageNode = memo(function LineageNode({ id, data }: NodeProps) {
  const colorBy = useContext(ColorCtx);
  const kind = data.kind as GraphNodeKind;
  const state = data.state as LineageState | undefined;
  const c = colorBy === "kind" || !state ? KIND_COLORS[kind] : swatchOf(colorBy, state);
  const canCollapse = !data.noCollapse;
  const toggle = useContext(CollapseContext);

  return (
    <FlowNode
      kind={kind}
            title={data.label as string}
      meta={state?.size ? tableSizeText(state.size.rows, state.size.columns) : undefined}
      bg={c.bg}
      border={c.border}
      badge={state?.openIssues}
      badgeTitle={`未解決の Issue ${state?.openIssues ?? 0} 件`}
      onLeft={canCollapse && data.hasUp ? () => toggle(id, "left") : undefined}
      onRight={canCollapse && data.hasDown ? () => toggle(id, "right") : undefined}
      leftOpen={!data.cLeft}
      rightOpen={!data.cRight}
    />
  );
});

const lineageNodeTypes = { lineage: LineageNode };

export function LineageGraph({ viewId, shared = false }: { viewId?: string; shared?: boolean }) {
  const router = useRouter();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const { ctx, menuRef, onNodeContextMenu, onPaneClick, go } =
    useGraphContextMenu<GraphNodeKind>();

  const [allNodes, setAllNodes] = useState<LNode[]>([]);
  const [allEdges, setAllEdges] = useState<LEdge[]>([]);
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [currentViewId, setCurrentViewId] = useState<string | undefined>(viewId);
  const [currentLabel, setCurrentLabel] = useState("");
  const [editNodeIds, setEditNodeIds] = useState<Set<string>>(new Set());
  const [editMode, setEditMode] = useState(false);
  const [showViewList, setShowViewList] = useState(false);
  const [showSearchPanel, setShowSearchPanel] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [hiddenNodes, setHiddenNodes] = useState<Set<string>>(new Set());
  const [colorBy, setColorBy] = useState<ColorBy>("kind");
  const collapseActive = useRef(false);
  const adjacencyRef = useRef<Adjacency>(buildAdjacency([]));

  const toggleCollapse = useCallback((nodeId: string, dir: "left" | "right") => {
    collapseActive.current = true;
    setHiddenNodes((prev) => toggled(prev, adjacencyRef.current, nodeId, dir));
  }, []);

  const legendCounts = useMemo(() => {
    const byKind: Partial<Record<GraphNodeKind, number>> = {};
    const bySwatch: Record<string, number> = {};
    for (const n of nodes) {
      const k = n.data.kind as GraphNodeKind;
      const bucket: GraphNodeKind = k === "app" ? "dashboard" : k;
      byKind[bucket] = (byKind[bucket] ?? 0) + 1;
      const st = n.data.state as LineageState | undefined;
      if (st && colorBy !== "kind") {
        const key = swatchOf(colorBy, st).key;
        bySwatch[key] = (bySwatch[key] ?? 0) + 1;
      }
    }
    return { byKind, bySwatch };
  }, [nodes, colorBy]);

  useEffect(() => {
    if (shared) {
      void (async () => {
        const list = await fetch("/api/lineage/view").then((r) => r.json());
        const views = (list.views ?? []) as SavedView[];
        setSavedViews(views);
        const pick = viewId && views.some((v) => v.id === viewId) ? viewId : views[0]?.id;
        if (pick) await loadShared(pick);
      })();
      return;
    }
    Promise.all([
      fetch("/api/lineage").then((r) => r.json()),
      fetch("/api/lineage/views").then((r) => r.json()),
    ]).then(([lineageData, viewsData]) => {
      const ln = lineageData.nodes as LNode[];
      const le = lineageData.edges as LEdge[];
      setAllNodes(ln);
      setAllEdges(le);
      setSavedViews(viewsData.views ?? []);

      const targetView = viewId
        ? (viewsData.views as SavedView[]).find((v) => v.id === viewId)
        : undefined;

      if (targetView) {
        setCurrentViewId(targetView.id);
        setCurrentLabel(targetView.label);
        setEditNodeIds(new Set(targetView.nodeIds));
        renderView(ln, le, new Set(targetView.nodeIds), targetView.id);
      } else {
        renderFull(ln, le);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewId, shared]);

  useEffect(() => {
    if (!collapseActive.current || editMode || allNodes.length === 0) return;
    if (hiddenNodes.size === 0) {
      collapseActive.current = false;
      if (currentViewId) {
        const view = savedViews.find((v) => v.id === currentViewId);
        if (view) { renderView(allNodes, allEdges, new Set(view.nodeIds), view.id); return; }
      }
      renderFull(allNodes, allEdges);
      return;
    }

    let activeIds: Set<string>;
    if (currentViewId) {
      const view = savedViews.find((v) => v.id === currentViewId);
      activeIds = view ? new Set(view.nodeIds) : new Set(allNodes.map((n) => n.id));
    } else {
      activeIds = new Set(allNodes.map((n) => n.id));
    }

    const activeEdges = allEdges.filter((e) => activeIds.has(e.from) && activeIds.has(e.to));
    const hidden = computeHiddenNodes(activeIds, activeEdges, hiddenNodes);
    const visibleIds = new Set([...activeIds].filter((id) => !hidden.has(id)));
    const visibleLNodes = allNodes.filter((n) => visibleIds.has(n.id));
    const visibleEdges = activeEdges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to));
    const adj = buildAdjacency(activeEdges);
    const posKey = currentViewId ? `lineage-view-pos-${currentViewId}` : POS_KEY;
    const savedPos = loadPos(posKey);
    const autoPos = layoutNodes(visibleLNodes, visibleEdges);

    setNodes((prev) => {
      const posMap = new Map(prev.map((n) => [n.id, n.position]));
      return visibleLNodes.map((n) => ({
        id: n.id,
        type: "lineage" as const,
        position: posMap.get(n.id) ?? savedPos[n.id] ?? autoPos[n.id] ?? { x: 0, y: 0 },
        data: {
          label: n.label,
          kind: n.kind,
          state: n.state,
          hasUp: adj.upSet.has(n.id),
          hasDown: adj.downSet.has(n.id),
          cRight: (adj.downstream.get(n.id) ?? []).some((id) => hiddenNodes.has(id)),
          cLeft: (adj.upstream.get(n.id) ?? []).some((id) => hiddenNodes.has(id)),
          noCollapse: false,
        },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
      }));
    });
    setEdges(visibleEdges.map(toFlowEdge));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenNodes]);

  function toFlowNode(n: LNode, position: { x: number; y: number }, adj: ReturnType<typeof buildAdjacency>, noCollapse = false) {
    return {
      id: n.id,
      type: "lineage" as const,
      position,
      data: {
        label: n.label,
        kind: n.kind,
        state: n.state,
        hasUp: adj.upSet.has(n.id),
        hasDown: adj.downSet.has(n.id),
        cRight: (adj.downstream.get(n.id) ?? []).some((id) => hiddenNodes.has(id)),
        cLeft: (adj.upstream.get(n.id) ?? []).some((id) => hiddenNodes.has(id)),
        noCollapse,
      },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    };
  }

  function renderFull(ln: LNode[], le: LEdge[]) {
    const saved = loadPos(POS_KEY);
    const pos = layoutNodes(ln, le);
    const adj = buildAdjacency(le);
    adjacencyRef.current = adj;
    setNodes(ln.map((n) => toFlowNode(n, saved[n.id] ?? pos[n.id] ?? { x: 0, y: 0 }, adj)));
    setEdges(le.map(toFlowEdge));
  }

  function renderView(ln: LNode[], le: LEdge[], ids: Set<string>, vid?: string) {
    const filteredNodes = ln.filter((n) => ids.has(n.id));
    const filteredEdges = le.filter((e) => ids.has(e.from) && ids.has(e.to));
    const posKey = vid ? `lineage-view-pos-${vid}` : POS_KEY;
    const saved = loadPos(posKey);
    const pos = layoutNodes(filteredNodes, filteredEdges);
    const adj = buildAdjacency(filteredEdges);
    adjacencyRef.current = adj;
    setNodes(filteredNodes.map((n) => toFlowNode(n, saved[n.id] ?? pos[n.id] ?? { x: 0, y: 0 }, adj)));
    setEdges(filteredEdges.map(toFlowEdge));
  }

  const addNodeToView = useCallback(
    (nodeId: string) => {
      setEditNodeIds((prev) => {
        const next = new Set(prev);
        next.add(nodeId);

        const nodesInView = allNodes.filter((n) => next.has(n.id));
        const edgesInView = allEdges.filter((e) => next.has(e.from) && next.has(e.to));
        const pos = layoutNodes(nodesInView, edgesInView);

        const adj = buildAdjacency(edgesInView);
        setNodes((nds) => {
          const existing = new Map(nds.map((n) => [n.id, n]));
          return nodesInView.map((n) => {
            const ex = existing.get(n.id);
            return {
              id: n.id,
              type: "lineage" as const,
              position: ex?.position ?? pos[n.id] ?? { x: 0, y: 0 },
              data: {
                label: n.label,
                kind: n.kind,
                state: n.state,
                hasUp: adj.upSet.has(n.id),
                hasDown: adj.downSet.has(n.id),
                cRight: false,
                cLeft: false,
                noCollapse: true,
              },
              sourcePosition: Position.Right,
              targetPosition: Position.Left,
            };
          });
        });
        setEdges(edgesInView.map(toFlowEdge));
        return next;
      });
      setSearchQuery("");
    },
    [allNodes, allEdges, setNodes, setEdges],
  );

  const removeNodeFromView = useCallback(
    (nodeId: string) => {
      setEditNodeIds((prev) => {
        const next = new Set(prev);
        next.delete(nodeId);

        const edgesInView = allEdges.filter((e) => next.has(e.from) && next.has(e.to));
        setNodes((nds) => nds.filter((n) => n.id !== nodeId));
        setEdges(edgesInView.map(toFlowEdge));
        return next;
      });
    },
    [allEdges, setNodes, setEdges],
  );

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase();
    return allNodes
      .filter(
        (n) =>
          !editNodeIds.has(n.id) &&
          (n.label.toLowerCase().includes(q) ||
            KIND_COLORS[n.kind]?.label?.toLowerCase().includes(q) ||
            n.id.toLowerCase().includes(q) ||
            (n.state.columns ?? []).some((c) => c.toLowerCase().includes(q))),
      )
      .slice(0, 12);
  }, [searchQuery, allNodes, editNodeIds]);

  function resetCollapse() {
    collapseActive.current = false;
    setHiddenNodes(new Set());
  }

  function enterEditMode() {
    setEditMode(true);
    setSearchQuery("");
    setShowSearchPanel(true);
    resetCollapse();
    if (currentViewId) {
      const view = savedViews.find((v) => v.id === currentViewId);
      if (view) {
        setEditNodeIds(new Set(view.nodeIds));
        return;
      }
    }
    setEditNodeIds(new Set());
    setNodes([]);
    setEdges([]);
  }

  function cancelEdit() {
    setEditMode(false);
    setSaving(false);
    setSearchQuery("");
    if (currentViewId) {
      const view = savedViews.find((v) => v.id === currentViewId);
      if (view) {
        setEditNodeIds(new Set(view.nodeIds));
        renderView(allNodes, allEdges, new Set(view.nodeIds), view.id);
        return;
      }
    }
    setEditNodeIds(new Set());
    renderFull(allNodes, allEdges);
  }

  function startSave() {
    if (editNodeIds.size === 0) return;
    setSaving(true);
    setSaveName(currentLabel || "");
  }

  async function handleSave() {
    const name = saveName.trim();
    if (!name || editNodeIds.size === 0) return;

    const positions: Record<string, { x: number; y: number }> = {};
    for (const n of nodes) {
      positions[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    }

    const id = currentViewId || generateId("lv_");
    const body = {
      id,
      label: name,
      nodeIds: [...editNodeIds],
      positions,
    };

    const res = await fetch("/api/lineage/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const saved = await res.json();
      setSavedViews((prev) => {
        const filtered = prev.filter((v) => v.id !== saved.id);
        return [...filtered, saved];
      });
      setCurrentViewId(saved.id);
      setCurrentLabel(saved.label);
      setSaving(false);
      setEditMode(false);
      router.replace(`/lineage?view=${saved.id}`);
    }
  }

  async function handleDelete(id: string) {
    await fetch("/api/lineage/views", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    setSavedViews((prev) => prev.filter((v) => v.id !== id));
    if (currentViewId === id) {
      setCurrentViewId(undefined);
      setCurrentLabel("");
      renderFull(allNodes, allEdges);
      router.replace("/lineage");
    }
  }

  async function loadShared(id: string) {
    const res = await fetch(`/api/lineage/view?id=${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const d = (await res.json()) as { view: SavedView; nodes: LNode[]; edges: LEdge[] };
    setAllNodes(d.nodes);
    setAllEdges(d.edges);
    setCurrentViewId(d.view.id);
    setCurrentLabel(d.view.label);
    setShowViewList(false);
    resetCollapse();
    renderView(d.nodes, d.edges, new Set(d.nodes.map((n) => n.id)), d.view.id);
  }

  function loadView(view: SavedView) {
    if (shared) {
      void loadShared(view.id);
      router.replace(`/lineage?view=${view.id}`);
      return;
    }
    setCurrentViewId(view.id);
    setCurrentLabel(view.label);
    setEditNodeIds(new Set(view.nodeIds));
    setShowViewList(false);
    resetCollapse();
    renderView(allNodes, allEdges, new Set(view.nodeIds), view.id);
    router.replace(`/lineage?view=${view.id}`);
  }

  function showAll() {
    setCurrentViewId(undefined);
    setCurrentLabel("");
    setEditNodeIds(new Set());
    setShowViewList(false);
    resetCollapse();
    renderFull(allNodes, allEdges);
    router.replace("/lineage");
  }

  const primary = ctx ? navTarget(ctx.nodeId, ctx.kind) : null;
  const pipeline = ctx ? pipelineTarget(ctx.kind) : null;
  const related = ctx ? relatedTarget(ctx.kind) : null;
  const menuEntries: MenuEntry[] = ctx
    ? [
        ...(primary ? [{ icon: ExternalLink, label: primary.label, onClick: () => go(primary.href) }] : []),
        ...(pipeline ? [{ icon: GitFork, label: pipeline.label, onClick: () => go(pipeline.href) }] : []),
        ...(related ? [{ icon: Box, label: related.label, onClick: () => go(related.href) }] : []),
        ...(ctx.kind === "dataset"
          ? [{ icon: Database, label: "データ取り込みを開く", onClick: () => go("/sources") }]
          : []),
        ...(ctx.kind === "dataset" || ctx.kind === "derived"
          ? [{ icon: GitFork, label: "分析ボードを開く", onClick: () => go("/analysis") }]
          : []),
        ...(editMode
          ? [{ icon: Minus, label: "ビューから削除", onClick: () => removeNodeFromView(ctx.nodeId), separator: true }]
          : []),
      ]
    : [];

  return (
    <div className="space-y-3">
      {}
      <div className="flex items-center gap-2 flex-wrap">
        {!editMode && !saving && (
          <>
            <GraphToolbar
              groups={[
                ...(shared
                  ? []
                  : [
                      [
                        { icon: Pencil, label: "編集", title: "ビューを編集", onClick: enterEditMode },
                        { icon: Maximize2, label: "全体", title: "全体を表示", onClick: showAll },
                      ],
                    ]),
                [
                  {
                    icon: FolderOpen,
                    label: savedViews.length > 0 ? `ビュー (${savedViews.length})` : "ビュー",
                    title: "保存済みビュー",
                    active: showViewList,
                    onClick: () => setShowViewList((v) => !v),
                  },
                ],
              ]}
            />
            <div className="relative">
              {showViewList && (
                <div className="absolute top-full left-0 mt-1 z-50 min-w-[220px] rounded-md border bg-popover shadow-lg py-1">
                  {!shared && (
                    <button
                      onClick={showAll}
                      className="w-full text-left px-3 py-1.5 text-xs hover:bg-accent/50 transition-colors"
                    >
                      全体表示
                    </button>
                  )}
                  {savedViews.length === 0 && (
                    <div className="px-3 py-2 text-[11px] text-muted-foreground">
                      {shared
                        ? "この業務には来歴ファイルが配られていません"
                        : "保存済みビューはありません"}
                    </div>
                  )}
                  {savedViews.map((v) => (
                    <div key={v.id} className="flex items-center group">
                      <button
                        onClick={() => loadView(v)}
                        className={`flex-1 text-left px-3 py-1.5 text-xs hover:bg-accent/50 transition-colors truncate ${
                          currentViewId === v.id ? "font-medium text-primary" : ""
                        }`}
                      >
                        {v.label}
                        {v.nodeIds && (
                          <span className="ml-1.5 text-[10px] text-muted-foreground">
                            {v.nodeIds.length}ノード
                          </span>
                        )}
                      </button>
                      <button
                        hidden={shared}
                        onClick={() => handleDelete(v.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 mr-1 rounded text-muted-foreground hover:text-destructive transition-opacity"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {currentViewId && (
              <span className="text-xs text-muted-foreground">
                表示中: <span className="font-medium text-foreground">{currentLabel}</span>
              </span>
            )}
          </>
        )}

        {!shared && editMode && !saving && (
          <>
            <span className="text-xs font-medium text-primary">編集中</span>
            <span className="text-xs text-muted-foreground">
              {editNodeIds.size}ノード
            </span>
            <Button
              size="sm"
              variant={showSearchPanel ? "secondary" : "outline"}
              onClick={() => setShowSearchPanel((v) => !v)}
            >
              <Search className="size-3.5 mr-1.5" />
              検索
            </Button>
            <Button
              size="sm"
              variant="default"
              onClick={startSave}
              disabled={editNodeIds.size === 0}
            >
              <Save className="size-3.5 mr-1.5" />
              保存
            </Button>
            <Button size="sm" variant="ghost" onClick={cancelEdit}>
              <X className="size-3.5 mr-1.5" />
              キャンセル
            </Button>
          </>
        )}

        {saving && (
          <>
            <Input
              autoFocus
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSave()}
              placeholder="ビュー名を入力"
              className="h-8 text-xs w-48"
            />
            <Button
              size="sm"
              variant="default"
              onClick={handleSave}
              disabled={!saveName.trim()}
            >
              <Save className="size-3.5 mr-1.5" />
              保存
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSaving(false)}
            >
              戻る
            </Button>
          </>
        )}
      </div>

      <div className={`${GRAPH_FRAME} h-[560px]`}>
        <ColorCtx.Provider value={colorBy}>
        <CollapseContext.Provider value={toggleCollapse}>
          <GraphFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={lineageNodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStop={() => {
              const posKey = currentViewId ? `lineage-view-pos-${currentViewId}` : POS_KEY;
              setNodes((nds) => (savePos(posKey, nds), nds));
            }}
            onNodeContextMenu={onNodeContextMenu}
            onPaneClick={(e) => {
              onPaneClick();
              if (showViewList) setShowViewList(false);
            }}
            fitView
          />
        </CollapseContext.Provider>
        </ColorCtx.Provider>

        {}
        {editMode && !saving && showSearchPanel && (
          <div className="absolute top-3 left-3 z-40 w-64">
            <div className="rounded-lg border bg-popover/95 backdrop-blur shadow-lg">
              <div className="flex items-center gap-2 px-3 py-2 border-b">
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  ref={searchRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ノードを検索して追加..."
                  className="flex-1 text-xs bg-transparent outline-none placeholder:text-muted-foreground/60"
                />
                {searchQuery ? (
                  <button onClick={() => setSearchQuery("")} className="text-muted-foreground hover:text-foreground" title="検索をクリア">
                    <X className="size-3" />
                  </button>
                ) : (
                  <button onClick={() => setShowSearchPanel(false)} className="text-muted-foreground hover:text-foreground" title="パネルを閉じる">
                    <X className="size-3" />
                  </button>
                )}
              </div>

              {}
              {searchQuery.trim() && (
                <div className="max-h-[280px] overflow-y-auto">
                  {searchResults.length === 0 && (
                    <div className="px-3 py-3 text-[11px] text-muted-foreground text-center">
                      該当するノードがありません
                    </div>
                  )}
                  {searchResults.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => addNodeToView(n.id)}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-accent/50 transition-colors text-left"
                    >
                      <Plus className="size-3 shrink-0 text-primary" />
                      {kindIconSmall(n.kind)}
                      <span className="truncate flex-1">{n.label}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {KIND_COLORS[n.kind]?.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {}
              {!searchQuery.trim() && editNodeIds.size > 0 && (
                <div className="max-h-[280px] overflow-y-auto">
                  <div className="px-3 py-1.5 text-[10px] text-muted-foreground font-medium border-b">
                    ビュー内ノード（{editNodeIds.size}）
                  </div>
                  {allNodes
                    .filter((n) => editNodeIds.has(n.id))
                    .map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs group hover:bg-accent/30 transition-colors"
                      >
                        {kindIconSmall(n.kind)}
                        <span className="truncate flex-1">{n.label}</span>
                        <button
                          onClick={() => removeNodeFromView(n.id)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-muted-foreground hover:text-destructive transition-opacity"
                          title="ビューから削除"
                        >
                          <Minus className="size-3" />
                        </button>
                      </div>
                    ))}
                </div>
              )}

              {!searchQuery.trim() && editNodeIds.size === 0 && (
                <div className="px-3 py-4 text-[11px] text-muted-foreground text-center">
                  ノード名を入力して検索
                </div>
              )}
            </div>
          </div>
        )}

        {}
        {ctx && <GraphContextMenu ctx={ctx} menuRef={menuRef} entries={menuEntries} />}

        <GraphKeyPanel
          top={
            <StyledSelect
              value={colorBy}
              onChange={(v: string) => setColorBy(v as ColorBy)}
              options={(Object.keys(COLOR_BY_LABEL) as ColorBy[]).map(
                (k) => [k, `色: ${COLOR_BY_LABEL[k]}`] as [string, string],
              )}
            />
          }
          kinds={["dataset", "derived", "pipeline", "object", "dashboard"]}
          labels={{ dashboard: "業務アプリ（部品を含む）" }}
          counts={legendCounts.byKind}
          swatches={
            colorBy === "kind"
              ? undefined
              : LEGENDS[colorBy].map((sw) => ({ ...sw, count: legendCounts.bySwatch[sw.key] ?? 0 }))
          }
        />
      </div>
    </div>
  );
}
