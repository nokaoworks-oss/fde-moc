"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useNodesState,
  type Connection,
  type Node,
  type Edge,
} from "@xyflow/react";
import {
  Database,
  GitMerge,
  Rows3,
  Plus,
  Save,
  Loader2,
  Table2,
  Trash2,
  X,
  FolderTree,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StyledSelect } from "@/components/ui/styled-select";
import {
  TOOL_BTN,
  TOOL_BTN_LABEL,
  GraphToolbar,
  GraphKeyPanel,
  GraphContextMenu,
  useGraphContextMenu,
  layoutNodes,
  depthsOf,
  type GraphNodeKind,
  type MenuEntry,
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
import {
  StepPicker,
  StepEditor,
  PreviewTable,
  STEP_META,
  UNARY_OPS,
  blankStep,
  type Column,
  type DsMeta,
  type Step,
  type UnaryOp,
} from "@/components/step-parts";
import { generateId } from "@/lib/utils";
import { upstreamGraph } from "@/lib/graph/collapse";
import { tableSizeText } from "@/lib/format";
import type { GraphNodeOp, PipelineGraph } from "@/lib/ontology/schema";

type GNode = { id: string; op: GraphNodeOp; x: number; y: number };
type GEdge = { from: string; to: string; handle?: "left" | "right" };
type SavedPipe = {
  id: string;
  label: string;
  graph: PipelineGraph;
  outputDataset: string;
  folder: string;
};

function nodeLabel(op: GraphNodeOp, dsById: Map<string, DsMeta>): string {
  if (op.op === "source") return dsById.get(op.dataset)?.name ?? op.dataset;
  if (op.op === "step") return STEP_META[op.step.op].label;
  return op.op === "join" ? "結合（JOIN）" : "ユニオン";
}

export function PipelineEditor({ openId }: { openId?: string } = {}) {
  const [gnodes, setGnodes] = useState<GNode[]>([]);
  const [gedges, setGedges] = useState<GEdge[]>([]);
  const [outputNode, setOutputNode] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string>("");

  const [datasets, setDatasets] = useState<DsMeta[]>([]);
  const [pipes, setPipes] = useState<SavedPipe[]>([]);
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string>("");

  const [addOpen, setAddOpen] = useState(false);
  const [repoOpen, setRepoOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ name: string; updated: boolean } | null>(null);
  const [error, setError] = useState("");

  const [inputCols, setInputCols] = useState<Column[]>([]);
  const [preview, setPreview] = useState<{ columns: Column[]; rows: Record<string, unknown>[] } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const dsById = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);
  const selected = gnodes.find((n) => n.id === selectedId);

  const graph: PipelineGraph = useMemo(
    () => ({
      nodes: gnodes.map((n) => ({ id: n.id, op: n.op, x: n.x, y: n.y })),
      edges: gedges,
      outputNode: outputNode || gnodes[gnodes.length - 1]?.id || "",
    }),
    [gnodes, gedges, outputNode],
  );

  const ids = useMemo(() => gnodes.map((n) => n.id), [gnodes]);
  const links = useMemo(() => gedges.map((e) => ({ from: e.from, to: e.to })), [gedges]);
  const { hidden, toggle, marks } = useGraphCollapse(ids, links);
  const { ctx, setCtx, menuRef, onNodeContextMenu, onPaneClick: closeMenu } = useGraphContextMenu<GraphNodeKind>();

  const loadAll = useCallback(async () => {
    const [d, reg] = await Promise.all([
      fetch("/api/datasets").then((r) => r.json()),
      fetch("/api/registry").then((r) => r.json()),
    ]);
    const dss: DsMeta[] = d.datasets ?? [];
    setDatasets(dss);
    const folderOf = new Map(dss.map((x) => [x.id, x.folder ?? ""]));
    setPipes(
      (reg.pipelines ?? [])
        .filter((p: { kind: string }) => p.kind === "graph")
        .map((p: { id: string; label: string; graph: PipelineGraph; output: { dataset: string } }) => ({
          id: p.id,
          label: p.label,
          graph: p.graph,
          outputDataset: p.output.dataset,
          folder: folderOf.get(p.output.dataset) ?? "",
        })),
    );
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAll().catch(() => {});
  }, [loadAll]);

  const openedRef = useRef(false);
  useEffect(() => {
    if (!openId || openedRef.current || pipes.length === 0) return;
    const p = pipes.find((x) => x.id === openId);
    if (!p) return;
    openedRef.current = true;
    loadPipeline(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, pipes]);

  const previewNode = useCallback(
    async (nodeId: string, g: PipelineGraph) => {
      const res = await fetch("/api/pipelines/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ graph: { ...g, ...upstreamGraph(g.nodes, g.edges, nodeId), outputNode: nodeId }, nodeId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "プレビューに失敗しました");
      return data as { columns: Column[]; rows: Record<string, unknown>[] };
    },
    [],
  );

  useEffect(() => {
    if (!selected || selected.op.op === "source") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInputCols([]);
      return;
    }
    const upstream = gedges.find((e) => e.to === selected.id && e.handle !== "right");
    if (!upstream) {
      setInputCols([]);
      return;
    }
    let alive = true;
    previewNode(upstream.from, graph)
      .then((r) => { if (alive) setInputCols(r.columns); })
      .catch(() => { if (alive) setInputCols([]); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, gedges, previewNode]);

  const graphRef = useRef(graph);
  graphRef.current = graph;
  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewing(true);
    previewNode(selectedId, graphRef.current)
      .then((r) => { if (alive) setPreview(r); })
      .catch(() => { if (alive) setPreview(null); })
      .finally(() => { if (alive) setPreviewing(false); });
    return () => { alive = false; };
  }, [selectedId, gedges, previewNode]);

  const columns = useMemo(() => inputCols.map((c) => c.name), [inputCols]);

  const anchorId = selected?.id ?? (gnodes.some((n) => n.id === outputNode) ? outputNode : "");

  function place(): { x: number; y: number } {
    const a = gnodes.find((n) => n.id === anchorId);
    if (a) return { x: a.x + 220, y: a.y };
    return { x: 40 + gnodes.length * 40, y: 40 + gnodes.length * 30 };
  }

  function addProcessing(op: GraphNodeOp) {
    if (!anchorId) {
      setError("加工する相手がありません。先に「起点」でデータセットを置いてください。");
      return;
    }
    addNode(op, anchorId, op.op === "join" ? "left" : undefined);
  }

  function addNode(op: GraphNodeOp, connectFrom?: string, handle?: "left" | "right"): string {
    const id = generateId("n", 6);
    const pos = place();
    setGnodes((prev) => [...prev, { id, op, x: pos.x, y: pos.y }]);
    if (connectFrom) setGedges((prev) => [...prev, { from: connectFrom, to: id, handle }]);
    setOutputNode(id);
    setSelectedId(id);
    setPreview(null);
    setSaved(null);
    setError("");
    setSettingsOpen(true);
    return id;
  }

  function removeNode(id: string) {
    setGnodes((prev) => prev.filter((n) => n.id !== id));
    setGedges((prev) => prev.filter((e) => e.from !== id && e.to !== id));
    if (outputNode === id) setOutputNode("");
    if (selectedId === id) setSelectedId("");
  }

  const onConnect = useCallback(
    (c: Connection) => {
      const from = c.source;
      const to = c.target;
      if (!from || !to || from === to) return;
      const target = gnodes.find((n) => n.id === to);
      if (!target) return;
      const handle =
        c.targetHandle === "left" || c.targetHandle === "right" ? c.targetHandle : undefined;
      setGedges((prev) => {
        const keep =
          target.op.op === "union"
            ? prev.filter((e) => !(e.from === from && e.to === to))
            : prev.filter((e) => !(e.to === to && e.handle === handle));
        return [...keep, { from, to, handle }];
      });
      setError("");
    },
    [gnodes],
  );

  function updateStep(next: Step) {
    if (!selected || selected.op.op !== "step") return;
    if (next.op === "join" || next.op === "union") return;
    setGnodes((prev) =>
      prev.map((n) => (n.id === selected.id ? { ...n, op: { op: "step", step: next } } : n)),
    );
    setPreview(null);
  }

  const onNodeDragStop = useCallback((_e: unknown, _node: Node, moved: Node[]) => {
    const at = new Map(moved.map((n) => [n.id, n.position]));
    setGnodes((prev) =>
      prev.map((n) => {
        const p = at.get(n.id);
        return p ? { ...n, x: Math.round(p.x), y: Math.round(p.y) } : n;
      }),
    );
    setSaved(null);
  }, []);

  function placed(
    nodes: { id: string; op: GraphNodeOp; x: number; y: number }[],
    edges: { from: string; to: string }[],
  ): GNode[] {
    const first = nodes[0];
    const stacked =
      nodes.length > 1 && nodes.every((n) => n.x === first.x && n.y === first.y);
    if (!stacked) return nodes.map((n) => ({ id: n.id, op: n.op, x: n.x, y: n.y }));
    const depth = depthsOf(nodes.map((n) => n.id), edges);
    const pos = layoutNodes(
      nodes.map((n) => ({ id: n.id, depth: depth[n.id] ?? 0 })),
      edges,
      { colGap: 260, rowGap: 110, originX: 40, originY: 30 },
    );
    return nodes.map((n) => ({ id: n.id, op: n.op, ...(pos[n.id] ?? { x: n.x, y: n.y }) }));
  }

  function loadPipeline(p: SavedPipe) {
    setGnodes(placed(p.graph.nodes, p.graph.edges));
    setGedges(p.graph.edges);
    setOutputNode(p.graph.outputNode);
    setEditingId(p.id);
    setName(p.label);
    setSelectedId("");
    setPreview(null);
    setInputCols([]);
    setSaved(null);
    setError("");
    setRepoOpen(false);
  }

  function reset() {
    setGnodes([]);
    setGedges([]);
    setOutputNode("");
    setSelectedId("");
    setEditingId("");
    setName("");
    setPreview(null);
    setInputCols([]);
    setSaved(null);
    setError("");
  }

  async function showPreview() {
    if (!selected) return;
    setPreviewing(true);
    setError("");
    try {
      setPreview(await previewNode(selected.id, graph));
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : "プレビューに失敗しました");
    } finally {
      setPreviewing(false);
    }
  }

  async function save() {
    if (!name.trim()) return setError("出力データセット名を入れてください。");
    if (!graph.outputNode) return setError("出力にするノードを選んでください。");
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/pipelines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ graph, name: name.trim(), editId: editingId || undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return setError(data.error ?? "保存に失敗しました");
      setSaved({ name: name.trim(), updated: !!editingId });
      if (!editingId && data.dataset?.pipelineId) setEditingId(data.dataset.pipelineId);
      await loadAll();
    } finally {
      setSaving(false);
    }
  }

  const nodeContent = useMemo(
    () =>
      gnodes
        .filter((n) => !hidden.has(n.id))
        .map((n) => ({
          id: n.id,
          type: "flow" as const,
          data: {
            kind: n.op.op === "source" ? "dataset" : "pipeline",
            label: nodeLabel(n.op, dsById),
            meta:
              n.op.op === "source"
                ? tableSizeText(dsById.get(n.op.dataset)?.rowCount ?? 0, dsById.get(n.op.dataset)?.columns.length ?? 0)
                : n.op.op === "step"
                  ? STEP_META[n.op.step.op].category
                  : n.op.op === "join"
                    ? n.op.kind === "inner" ? "内部結合" : "左外部結合"
                    : "縦に積む",
            tag: n.id === graph.outputNode ? "出力" : undefined,
            targets:
              n.op.op === "join"
                ? [{ id: "left", top: 12 }, { id: "right", top: 26 }]
                : n.op.op === "source"
                  ? []
                  : undefined,
            connectable: true,
            ...marks(n.id),
          } satisfies FlowData,
        })),
    [gnodes, dsById, graph.outputNode, hidden, marks],
  );

  const contentKey = JSON.stringify(nodeContent);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>([]);

  const latest = useRef({ nodeContent, gnodes });
  latest.current = { nodeContent, gnodes };

  useEffect(() => {
    const { nodeContent: content, gnodes: g } = latest.current;
    const at = new Map(g.map((n) => [n.id, { x: n.x, y: n.y }]));
    setRfNodes(content.map((n) => ({ ...n, position: at.get(n.id) ?? { x: 0, y: 0 } })));
  }, [contentKey, setRfNodes]);

  const rfEdges: Edge[] = useMemo(
    () =>
      gedges
        .filter((e) => !hidden.has(e.from) && !hidden.has(e.to))
        .map((e, i) =>
        flowEdge({
          id: `e${i}:${e.from}-${e.to}-${e.handle ?? ""}`,
          from: e.from,
          to: e.to,
          targetHandle: e.handle,
          label: e.handle === "left" ? "左" : e.handle === "right" ? "右" : undefined,
        }),
      ),
    [gedges, hidden],
  );

  const joinSel = selected?.op.op === "join" ? selected.op : null;

  const menuEntries: MenuEntry[] = ctx
    ? [
        { icon: Target, label: "出力にする", onClick: () => { setOutputNode(ctx.nodeId); setCtx(null); } },
        { icon: Trash2, label: "ノードを削除", onClick: () => { removeNode(ctx.nodeId); setCtx(null); }, separator: true },
      ]
    : [];

  return (
    <div className="flex flex-col h-[calc(100vh-4.5rem)] gap-3">
      {}
      <GraphToolbar
        groups={[
          [
            {
              key: "source",
              custom: (
                <div className="relative">
                  <button className={TOOL_BTN} onClick={() => { setAddOpen((v) => !v); setRepoOpen(false); }}>
                    <Database className="size-4" />
                    <span className={TOOL_BTN_LABEL}>起点</span>
                  </button>
                  {addOpen && (
                    <div className="absolute z-30 mt-1 w-60 rounded-md border bg-popover shadow-lg p-1">
                      <div className="px-2 py-1 text-[10px] text-muted-foreground">データセット</div>
                      <div className="max-h-56 overflow-auto">
                        {datasets.map((d) => (
                          <button
                            key={d.id}
                            onClick={() => { addNode({ op: "source", dataset: d.id }); setAddOpen(false); }}
                            className="block w-full text-left px-2 py-1 text-sm hover:bg-accent rounded"
                          >
                            {d.name}
                          </button>
                        ))}
                        {datasets.length === 0 && (
                          <div className="px-2 py-1 text-xs text-muted-foreground">データセットがありません</div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "step",
              custom: (
                <StepPicker
                  tool
                  label="加工"
                  ops={UNARY_OPS}
                  onAdd={(op: UnaryOp) => addProcessing({ op: "step", step: blankStep(op) })}
                />
              ),
            },
            {
              icon: GitMerge,
              label: "結合",
              onClick: () => addProcessing({ op: "join", kind: "left", on: [{ left: "", right: "" }] }),
            },
            { icon: Rows3, label: "ユニオン", onClick: () => addProcessing({ op: "union" }) },
          ],
          [
            {
              key: "repo",
              custom: (
                <div className="relative">
                  <button className={TOOL_BTN} onClick={() => { setRepoOpen((v) => !v); setAddOpen(false); }}>
                    <FolderTree className="size-4" />
                    <span className={TOOL_BTN_LABEL}>リポジトリ</span>
                  </button>
                  {repoOpen && <RepoBrowser pipes={pipes} onOpen={loadPipeline} onClose={() => setRepoOpen(false)} />}
                </div>
              ),
            },
            ...(gnodes.length > 0 ? [{ icon: Plus, label: "新規", onClick: reset }] : []),
          ],
        ]}
        right={
          <>
            {editingId && (
              <Badge variant="secondary" className="text-[10px]">編集中: 既存パイプラインを更新します</Badge>
            )}
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="出力データセット名"
              className="h-8 w-52"
            />
            <Button size="sm" onClick={save} disabled={saving || gnodes.length === 0}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {editingId ? "更新して保存" : "データセットとして保存"}
            </Button>
          </>
        }
      />

      {saved && (
        <div className="rounded-md border border-primary/40 bg-card px-4 py-2 text-sm flex items-center gap-2">
          <Badge variant="secondary" className="text-[10px]">{saved.updated ? "更新完了" : "保存完了"}</Badge>
          「{saved.name}」を出力データセットとして{saved.updated ? "更新" : "保存"}しました。元データ更新時に自動で再計算されます。
          <a href="/datasets" className="text-primary underline underline-offset-2">データセットで確認</a>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {}
      <div className="flex-1 min-h-52 flex flex-col gap-3 overflow-hidden">
        {}
        <div className={`${GRAPH_FRAME} flex-1 min-h-40`}>
          <CollapseContext.Provider value={toggle}>
          <GraphFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={flowNodeTypes}
            onNodeContextMenu={onNodeContextMenu}
            onNodesChange={onNodesChange}
            onNodeDragStop={onNodeDragStop}
            onConnect={onConnect}
            onNodeClick={(_, n) => { setSelectedId(n.id); setPreview(null); setError(""); }}
            onPaneClick={() => { setSelectedId(""); closeMenu(); }}
            defaultViewport={{ x: 20, y: 20, zoom: 0.85 }}
            minZoom={0.2}
          />
          </CollapseContext.Provider>

          {ctx && <GraphContextMenu ctx={ctx} menuRef={menuRef} entries={menuEntries} />}

          <GraphKeyPanel
            kinds={["dataset", "pipeline"]}
            labels={{ dataset: "起点のデータセット", pipeline: "加工・結合" }}
            counts={{
              dataset: gnodes.filter((n) => n.op.op === "source").length,
              pipeline: gnodes.filter((n) => n.op.op !== "source").length,
            }}
          />
        </div>

        {}
        {selected && (
          <div className="h-[22rem] shrink-0 rounded-lg border bg-card flex flex-col overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 border-b shrink-0">
              <span className="text-sm font-medium truncate">{nodeLabel(selected.op, dsById)}</span>
              <div className="ml-auto flex items-center gap-1">
                <Button
                  variant={selected.id === graph.outputNode ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => setOutputNode(selected.id)}
                  title="このノードの結果を出力データセットにする"
                >
                  <Target className="size-4" />
                  出力にする
                </Button>
                <Button variant="outline" size="sm" onClick={showPreview} disabled={previewing}>
                  {previewing ? <Loader2 className="size-4 animate-spin" /> : <Table2 className="size-4" />}
                  表示
                </Button>
                <button
                  className="text-muted-foreground hover:text-destructive px-1"
                  onClick={() => removeNode(selected.id)}
                  title="ノードを削除"
                >
                  <Trash2 className="size-4" />
                </button>
                <button className="text-muted-foreground hover:text-foreground px-1" onClick={() => setSelectedId("")}>
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="p-3 space-y-3 overflow-auto">
              {}
              <details
                open={settingsOpen}
                onToggle={(e) => setSettingsOpen(e.currentTarget.open)}
                className="rounded-md border bg-muted/30"
              >
                <summary className="cursor-pointer list-none px-2.5 py-1.5 text-xs font-medium marker:content-none">
                  {settingsOpen ? "▾" : "▸"} このノードの設定
                </summary>
                <div className="space-y-3 border-t p-2.5">
              {selected.op.op === "source" && (
                <p className="text-xs text-muted-foreground">
                  起点のデータセットです。右の差し口から加工ノードへつないでください。
                </p>
              )}

              {selected.op.op === "union" && (
                <p className="text-xs text-muted-foreground">
                  左の差し口に 2 つ以上つなぐと、縦に積んだ 1 つの表になります。
                </p>
              )}

              {joinSel && (
                <JoinNodeEditor
                  cfg={joinSel}
                  nodeId={selected.id}
                  edges={gedges}
                  graph={graph}
                  previewNode={previewNode}
                  onChange={(next) =>
                    setGnodes((prev) =>
                      prev.map((n) => (n.id === selected.id ? { ...n, op: next } : n)),
                    )
                  }
                />
              )}

              {selected.op.op === "step" && (
                <>
                  {columns.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      入力がつながっていないので、扱える列がまだ分かりません。左の差し口に上流のノードをつないでください。
                    </p>
                  )}
                  <StepEditor
                    step={selected.op.step}
                    columns={columns}
                    datasets={datasets}
                    dsById={dsById}
                    onChange={updateStep}
                  />
                </>
              )}
                </div>
              </details>

              {preview ? (
                <PreviewTable columns={preview.columns} rows={preview.rows} />
              ) : previewing ? (
                <p className="text-xs text-muted-foreground">表を取り出しています…</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  設定を変えました。「表示」を押すと、この時点の結果を取り直します。
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function JoinNodeEditor({
  cfg, nodeId, edges, graph, previewNode, onChange,
}: {
  cfg: Extract<GraphNodeOp, { op: "join" }>;
  nodeId: string;
  edges: GEdge[];
  graph: PipelineGraph;
  previewNode: (nodeId: string, g: PipelineGraph) => Promise<{ columns: Column[] }>;
  onChange: (next: Extract<GraphNodeOp, { op: "join" }>) => void;
}) {
  const [left, setLeft] = useState<string[]>([]);
  const [right, setRight] = useState<string[]>([]);

  const leftFrom = edges.find((e) => e.to === nodeId && e.handle === "left")?.from;
  const rightFrom = edges.find((e) => e.to === nodeId && e.handle === "right")?.from;

  useEffect(() => {
    let alive = true;
    const pick = async (id: string | undefined, set: (v: string[]) => void) => {
      if (!id) return set([]);
      try {
        const r = await previewNode(id, graph);
        if (alive) set(r.columns.map((c) => c.name));
      } catch {
        if (alive) set([]);
      }
    };
    void pick(leftFrom, setLeft);
    void pick(rightFrom, setRight);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftFrom, rightFrom, previewNode]);

  const opts = (cols: string[]): [string, string][] => cols.map((c) => [c, c]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground w-16">結合の種類</span>
        <StyledSelect
          value={cfg.kind}
          onChange={(v) => onChange({ ...cfg, kind: v as "inner" | "left" })}
          options={[["left", "左外部結合（左を残す）"], ["inner", "内部結合（両方にある行だけ）"]]}
        />
      </div>
      {(!leftFrom || !rightFrom) && (
        <p className="text-xs text-muted-foreground">
          左右の差し口に 1 つずつつないでください（{!leftFrom && "左"}{!leftFrom && !rightFrom && "と"}{!rightFrom && "右"}が空です）。
        </p>
      )}
      {cfg.on.map((c, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <StyledSelect
            value={c.left}
            onChange={(v) => onChange({ ...cfg, on: cfg.on.map((x, j) => (j === i ? { ...x, left: v } : x)) })}
            options={opts(left)}
          />
          <span className="text-xs text-muted-foreground">=</span>
          <StyledSelect
            value={c.right}
            onChange={(v) => onChange({ ...cfg, on: cfg.on.map((x, j) => (j === i ? { ...x, right: v } : x)) })}
            options={opts(right)}
          />
          {cfg.on.length > 1 && (
            <button
              className="text-muted-foreground hover:text-destructive"
              onClick={() => onChange({ ...cfg, on: cfg.on.filter((_, j) => j !== i) })}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      <button
        className="text-xs text-primary hover:underline flex items-center gap-1"
        onClick={() => onChange({ ...cfg, on: [...cfg.on, { left: "", right: "" }] })}
      >
        <Plus className="size-3" /> 条件を追加
      </button>
    </div>
  );
}

type PipeFolder = { name: string; path: string; folders: PipeFolder[]; pipes: SavedPipe[] };

function buildPipeTree(pipes: SavedPipe[]): PipeFolder {
  const root: PipeFolder = { name: "", path: "", folders: [], pipes: [] };
  for (const p of pipes) {
    let cur = root;
    if (p.folder) {
      for (const seg of p.folder.split("/").filter(Boolean)) {
        let next = cur.folders.find((f) => f.name === seg);
        if (!next) {
          next = { name: seg, path: cur.path ? `${cur.path}/${seg}` : seg, folders: [], pipes: [] };
          cur.folders.push(next);
        }
        cur = next;
      }
    }
    cur.pipes.push(p);
  }
  return root;
}

function RepoBrowser({
  pipes, onOpen, onClose,
}: {
  pipes: SavedPipe[];
  onOpen: (p: SavedPipe) => void;
  onClose: () => void;
}) {
  const tree = useMemo(() => buildPipeTree(pipes), [pipes]);
  return (
    <div className="absolute z-30 mt-1 w-72 rounded-md border bg-popover shadow-lg">
      <div className="flex items-center justify-between px-2 py-1 border-b">
        <span className="text-[10px] text-muted-foreground">保存済みパイプライン</span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="size-3.5" />
        </button>
      </div>
      <div className="max-h-64 overflow-auto p-1">
        {pipes.length === 0 ? (
          <div className="px-2 py-2 text-xs text-muted-foreground text-center">まだありません</div>
        ) : (
          <PipeTree node={tree} depth={0} onOpen={onOpen} />
        )}
      </div>
    </div>
  );
}

function PipeTree({ node, depth, onOpen }: { node: PipeFolder; depth: number; onOpen: (p: SavedPipe) => void }) {
  return (
    <>
      {node.folders.map((f) => (
        <PipeFolderBranch key={f.path} node={f} depth={depth} onOpen={onOpen} />
      ))}
      {node.pipes.map((p) => (
        <button
          key={p.id}
          onClick={() => onOpen(p)}
          className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-sm hover:bg-accent text-left"
          style={{ paddingLeft: 8 + depth * 12 }}
        >
          <Database className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{p.label}</span>
          <span className="ml-auto text-[10px] text-muted-foreground shrink-0">
            {p.graph.nodes.length} ノード
          </span>
        </button>
      ))}
    </>
  );
}

function PipeFolderBranch({ node, depth, onOpen }: { node: PipeFolder; depth: number; onOpen: (p: SavedPipe) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-accent text-left"
        style={{ paddingLeft: 8 + depth * 12 }}
      >
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        {open ? <FolderOpen className="size-3.5" /> : <Folder className="size-3.5" />}
        <span className="truncate">{node.name}</span>
      </button>
      {open && <PipeTree node={node} depth={depth + 1} onOpen={onOpen} />}
    </div>
  );
}
