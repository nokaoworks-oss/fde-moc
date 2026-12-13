"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  useNodesState,
  type Connection,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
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
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StyledSelect } from "@/components/ui/styled-select";
import {
  KIND_COLORS,
  TOOL_BTN,
  TOOL_BTN_LABEL,
  layoutNodes,
  depthsOf,
} from "@/components/graph-parts";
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
import type { GraphNodeOp, PipelineGraph } from "@/lib/ontology/schema";

/**
 * パイプラインエディタ（ノードグラフ）。
 *
 * 画面に置くのは 4 種類のノードだけ: 起点・加工・結合・ユニオン。
 * 加工の種類（絞込/集計/計算列…）はノードの中身で、編集は共通部品
 * （components/step-parts.tsx）が描く ―― 分析ボードと同じものを使う。
 *
 * 入力は**接続が決める**。ノードは自分の入力を持たない。だから同じ中間結果を
 * 2 本に分岐させたり、3 本を 1 つにまとめたりが、ノードを増やさずに書ける。
 * 出力は「どのノードの結果をデータセットにするか」を 1 つ選んで宣言する。
 *
 * ノードの位置は定義（defs/pipelines/<id>.json）に持つ。画面のローカル保存に
 * 置くと、別の端末で開いたときに全部が原点に重なって読めなくなる。
 */

type GNode = { id: string; op: GraphNodeOp; x: number; y: number };
type GEdge = { from: string; to: string; handle?: "left" | "right" };
type SavedPipe = {
  id: string;
  label: string;
  graph: PipelineGraph;
  outputDataset: string;
  folder: string;
};

/** ノードの見出し（画面にもリポジトリにも同じ呼び方を出す）。 */
function nodeLabel(op: GraphNodeOp, dsById: Map<string, DsMeta>): string {
  if (op.op === "source") return dsById.get(op.dataset)?.name ?? op.dataset;
  if (op.op === "step") return STEP_META[op.step.op].label;
  return op.op === "join" ? "結合（JOIN）" : "ユニオン";
}

/* ---------- キャンバスのノード ---------- */

type NodeData = { label: string; sub: string; isOutput: boolean };

/**
 * キャンバスのノード（Foundry Pipeline Builder の札に合わせた見た目）。
 *
 * 白い札の上段に「アイコン＋名前」、仕切りを挟んだ下段に「行数・列数」や
 * 加工の種類を出す。種類は左端の色帯で示す ―― 札全体を塗ると、
 * 選択中かどうかが分かりにくくなる。
 */
function shell(data: NodeData, selected: boolean, kind: "dataset" | "pipeline"): React.CSSProperties {
  const accent = KIND_COLORS[kind].border;
  const on = selected || data.isOutput;
  return {
    background: "var(--card)",
    color: "var(--foreground)",
    border: `1px solid ${on ? "var(--primary)" : "var(--border)"}`,
    borderLeft: `3px solid ${on ? "var(--primary)" : accent}`,
    borderRadius: 3,
    fontSize: 11,
    width: 168,
    overflow: "hidden",
    boxShadow: on ? "0 0 0 2px color-mix(in srgb, var(--primary) 25%, transparent)" : "0 1px 2px rgba(0,0,0,.06)",
  };
}

function NodeBody({ data, icon: Icon }: { data: NodeData; icon?: LucideIcon }) {
  return (
    <>
      <div className="flex items-center gap-1.5 px-2 py-1">
        {Icon && <Icon className="size-3 shrink-0 opacity-70" />}
        <span className="font-medium truncate">{data.label}</span>
        {data.isOutput && (
          <span className="ml-auto shrink-0 rounded bg-primary px-1 text-[9px] text-primary-foreground">
            出力
          </span>
        )}
      </div>
      <div className="border-t bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground truncate">
        {data.sub}
      </div>
    </>
  );
}

function SourceNode({ data, selected }: NodeProps) {
  const d = data as NodeData;
  return (
    <div style={shell(d, !!selected, "dataset")}>
      <NodeBody data={d} icon={Database} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function StepNode({ data, selected }: NodeProps) {
  const d = data as NodeData;
  return (
    <div style={shell(d, !!selected, "pipeline")}>
      <Handle type="target" position={Position.Left} />
      <NodeBody data={d} icon={Wand2} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** 結合は左右で入力の役割が違う。どちらに挿したかが結果を変えるので、差し口を分ける。 */
function JoinNode({ data, selected }: NodeProps) {
  const d = data as NodeData;
  return (
    <div style={shell(d, !!selected, "pipeline")}>
      <Handle type="target" id="left" position={Position.Left} style={{ top: 12 }} />
      <Handle type="target" id="right" position={Position.Left} style={{ top: 26 }} />
      <NodeBody data={d} icon={GitMerge} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function UnionNode({ data, selected }: NodeProps) {
  const d = data as NodeData;
  return (
    <div style={shell(d, !!selected, "pipeline")}>
      <Handle type="target" position={Position.Left} />
      <NodeBody data={d} icon={Rows3} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { source: SourceNode, step: StepNode, join: JoinNode, union: UnionNode };

/* ---------- エディタ本体 ---------- */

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

  // 選択ノードの入力（＝ステップが扱える列）と、そのノード自身の出力
  const [inputCols, setInputCols] = useState<Column[]>([]);
  const [preview, setPreview] = useState<{ columns: Column[]; rows: Record<string, unknown>[] } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  // 設定の開け閉め。既定は閉じる（出すのは表）。足したばかりのノードだけ開く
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
    // 非同期 fetch 後に setState するため実際には同期ではない（誤検知のため抑制）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAll().catch(() => {});
  }, [loadAll]);

  // 画面側で選ばれたパイプラインを開く。一覧が届いてから一度だけ。
  // 名指しされたものが無ければ **開かない**（別のものを代わりに開かない）。
  const openedRef = useRef(false);
  useEffect(() => {
    if (!openId || openedRef.current || pipes.length === 0) return;
    const p = pipes.find((x) => x.id === openId);
    if (!p) return;
    openedRef.current = true;
    loadPipeline(p);
    // loadPipeline は毎回作り直される。依存に入れると開き直しが走るので入れない
    // （openedRef で一度だけに抑えているのは、まさにそのため）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, pipes]);

  /** ノードの結果を合成して列と行を取る。ここが「保存前に確かめる」唯一の口。 */
  const previewNode = useCallback(
    async (nodeId: string, g: PipelineGraph) => {
      const res = await fetch("/api/pipelines/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ graph: g, nodeId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "プレビューに失敗しました");
      return data as { columns: Column[]; rows: Record<string, unknown>[] };
    },
    [],
  );

  // 選択が変わったら、そのノードの入力の列を engine から取り直す。
  // 画面で推測しないのは、計算列や集計で列が増減するため ―― 推測した列名で
  // 編集させると、保存のときに初めて「その列は無い」と分かる。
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
    // graph を依存に入れると編集のたびに取り直してしまう。接続と選択だけで引き直す。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, gedges, previewNode]);

  /**
   * 選んだノードの表を取りにいく。
   *
   * 以前は「表示」を押すまで何も出なかったので、選んでも結果が分からなかった。
   * 上流の列はどのみち選ぶたびに取りにいっているので、ここで 1 本増える。
   * 設定を編集したときは取り直さない（打つたびに投げることになる）――
   * そのときは「表示」を押してもらう。
   */
  const graphRef = useRef(graph);
  graphRef.current = graph;
  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    // 取りにいく合図。実際の更新は fetch のあとなので同期ではない（誤検知のため抑制）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewing(true);
    previewNode(selectedId, graphRef.current)
      .then((r) => { if (alive) setPreview(r); })
      .catch(() => { if (alive) setPreview(null); })
      .finally(() => { if (alive) setPreviewing(false); });
    return () => { alive = false; };
    // gedges は使っていないが、わざと依存に入れている ―― つなぎ替えたら結果が
    // 変わるので取り直す。中身の編集（graphRef 経由）では取り直さない
  }, [selectedId, gedges, previewNode]);

  const columns = useMemo(() => inputCols.map((c) => c.name), [inputCols]);

  /* ---- ノードの追加・接続・削除 ---- */

  function place(): { x: number; y: number } {
    if (selected) return { x: selected.x + 220, y: selected.y };
    return { x: 40 + gnodes.length * 40, y: 40 + gnodes.length * 30 };
  }

  function addNode(op: GraphNodeOp, connectFrom?: string): string {
    const id = generateId("n", 6);
    const pos = place();
    setGnodes((prev) => [...prev, { id, op, x: pos.x, y: pos.y }]);
    if (connectFrom) setGedges((prev) => [...prev, { from: connectFrom, to: id }]);
    // 足したノードが末端になるので、出力の宣言もそこへ寄せる（あとから付け替えられる）
    setOutputNode(id);
    setSelectedId(id);
    setPreview(null);
    setSaved(null);
    setError("");
    setSettingsOpen(true); // 足したばかりなので、まず設定を決めてもらう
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
        // ユニオンだけは同じ差し口に何本でも挿せる（縦に積む相手の数が可変）。
        // それ以外は差し口 1 つに入力 1 つ ―― 2 本挿さるとどちらが入力か決まらないので、
        // 挿し替えとして扱う。黙って 2 本にすると、結果が接続順で変わる。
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
    // 結合・ユニオンはノードなので、ステップとしては来ない
    if (next.op === "join" || next.op === "union") return;
    setGnodes((prev) =>
      prev.map((n) => (n.id === selected.id ? { ...n, op: { op: "step", step: next } } : n)),
    );
    setPreview(null);
  }

  /**
   * ドラッグが **終わってから** 定義へ書き戻す。
   *
   * 以前は移動のたび（＝1 フレームごと）に書き戻していた。すると定義から
   * ノードの配列を作り直すことになり、ReactFlow から見ると全ノードが
   * 毎フレーム別物になる ―― 寸法を測り直すので画面がちかちかした。
   * 動かしている間の位置は ReactFlow に持たせ、こちらは結果だけ受け取る
   * （オントロジーの関係図・データ来歴と同じ構え）。
   */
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

  /* ---- 保存・読み込み ---- */

  /**
   * 読み込んだノードに座標を与える。
   *
   * **全ノードが同じ座標なら並べ直す。** 画面を通さずに作った定義
   * （API・エージェント）は座標を持たず、既定の 0,0 のまま保存される。
   * そのまま描くと全部が左上に重なり、矢印だけが渦を巻いて「壊れている」
   * ように見える（実際そう見えた）。
   *
   * 人が動かした配置は **1 つでも違えば**そのまま残す ―― 開くたびに
   * 並べ直すと、整えた配置が黙って捨てられる。
   */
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

  /* ---- キャンバスの描画 ---- */

  /**
   * ノードの **内容**（種類・見出し・出力の印）。位置は入れない。
   * 位置を入れると、ドラッグ中に中身まで作り直すことになる。
   */
  const nodeContent = useMemo(
    () =>
      gnodes.map((n) => ({
        id: n.id,
        type: n.op.op,
        data: {
          label: nodeLabel(n.op, dsById),
          sub:
            n.op.op === "source"
              ? `${dsById.get(n.op.dataset)?.rowCount ?? 0} 行 · ${dsById.get(n.op.dataset)?.columns.length ?? 0} 列`
              : n.op.op === "step"
                ? STEP_META[n.op.step.op].category
                : n.op.op === "join"
                  ? n.op.kind === "inner" ? "内部結合" : "左外部結合"
                  : "縦に積む",
          isOutput: n.id === graph.outputNode,
        } satisfies NodeData,
      })),
    [gnodes, dsById, graph.outputNode],
  );

  // 内容が変わったときだけ同期する目印。ドラッグの終わりに位置を書き戻すと
  // `gnodes` は別物になるが、**この文字列は変わらない** ので描き直しは起きない。
  const contentKey = JSON.stringify(nodeContent);

  // ReactFlow にノードを持たせる（寸法・選択・ドラッグ中の位置は向こうの持ち物）。
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>([]);

  // 同期のときだけ最新の値が要る。依存に入れると位置の書き戻しで再同期が走る
  const latest = useRef({ nodeContent, gnodes });
  latest.current = { nodeContent, gnodes };

  useEffect(() => {
    const { nodeContent: content, gnodes: g } = latest.current;
    const at = new Map(g.map((n) => [n.id, { x: n.x, y: n.y }]));
    setRfNodes(content.map((n) => ({ ...n, position: at.get(n.id) ?? { x: 0, y: 0 } })));
    // contentKey が内容そのものなので、これだけで足りる（位置は依存に入れない）
  }, [contentKey, setRfNodes]);

  const rfEdges: Edge[] = useMemo(
    () =>
      gedges.map((e, i) => ({
        id: `e${i}:${e.from}-${e.to}-${e.handle ?? ""}`,
        source: e.from,
        target: e.to,
        targetHandle: e.handle,
        label: e.handle === "left" ? "左" : e.handle === "right" ? "右" : undefined,
        labelStyle: { fontSize: 10 },
        markerEnd: { type: MarkerType.ArrowClosed },
      })),
    [gedges],
  );

  const joinSel = selected?.op.op === "join" ? selected.op : null;

  return (
    <div className="flex flex-col h-[calc(100vh-4.5rem)] gap-3">
      {/* 道具箱: 起点 → 加工 → 出力 の順（左から右へ読む画面） */}
      <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/40 px-2 py-1">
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

        <StepPicker
          tool
          label="加工"
          ops={UNARY_OPS}
          onAdd={(op: UnaryOp) => addNode({ op: "step", step: blankStep(op) }, selectedId || undefined)}
        />
        <button
          className={TOOL_BTN}
          onClick={() => addNode({ op: "join", kind: "left", on: [{ left: "", right: "" }] }, selectedId || undefined)}
        >
          <GitMerge className="size-4" />
          <span className={TOOL_BTN_LABEL}>結合</span>
        </button>
        <button className={TOOL_BTN} onClick={() => addNode({ op: "union" }, selectedId || undefined)}>
          <Rows3 className="size-4" />
          <span className={TOOL_BTN_LABEL}>ユニオン</span>
        </button>

        <span className="w-px self-stretch bg-border mx-1.5 my-1" />

        <div className="relative">
          <button className={TOOL_BTN} onClick={() => { setRepoOpen((v) => !v); setAddOpen(false); }}>
            <FolderTree className="size-4" />
            <span className={TOOL_BTN_LABEL}>リポジトリ</span>
          </button>
          {repoOpen && <RepoBrowser pipes={pipes} onOpen={loadPipeline} onClose={() => setRepoOpen(false)} />}
        </div>

        {gnodes.length > 0 && (
          <button className={TOOL_BTN} onClick={reset}>
            <Plus className="size-4" />
            <span className={TOOL_BTN_LABEL}>新規</span>
          </button>
        )}
        {editingId && (
          <Badge variant="secondary" className="text-[10px]">編集中: 既存パイプラインを更新します</Badge>
        )}

        <div className="ml-auto flex items-center gap-2">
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
        </div>
      </div>

      {saved && (
        <div className="rounded-md border border-primary/40 bg-card px-4 py-2 text-sm flex items-center gap-2">
          <Badge variant="secondary" className="text-[10px]">{saved.updated ? "更新完了" : "保存完了"}</Badge>
          「{saved.name}」を出力データセットとして{saved.updated ? "更新" : "保存"}しました。元データ更新時に自動で再計算されます。
          <a href="/datasets" className="text-primary underline underline-offset-2">データセットで確認</a>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {/*
        **上がキャンバス、下が選んだノード。** 横に並べるとキャンバスが狭くなるし、
        画面は左から右・上から下に読むので、選んだ結果は下に出す。
      */}
      <div className="flex-1 min-h-52 flex flex-col gap-3 overflow-hidden">
        {/* 上: キャンバス */}
        <div className="flex-1 min-h-40 rounded-lg border overflow-hidden">
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStop={onNodeDragStop}
            onConnect={onConnect}
            onNodeClick={(_, n) => { setSelectedId(n.id); setPreview(null); setError(""); }}
            onPaneClick={() => setSelectedId("")}
            // **全体を収めない。** 31 ノードのパイプラインを 1 画面に収めると
            // 文字が読めない大きさになる（収めると 0.2 倍まで縮んだ）。
            // パイプラインは左から右へ読むものなので、**起点のある左上から**
            // 始めて、続きは人がスクロールする。全体を見たいときは
            // 左下の操作パネルの「全体表示」を押す。
            defaultViewport={{ x: 20, y: 20, zoom: 0.85 }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="var(--border)" gap={16} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {/* 下: 選んだノード（Foundry と同じ「グラフ＋フォーム」の構え） */}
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
              {/*
                **出すのは表。設定はたたんでおく。**
                加工の項目が多いと、それだけで下まで埋まって表が見えなくなる
                （何をしている加工かは分かっても、結果が分からない）。
                足したばかりのノードは設定を開いた状態で出す ―― まだ何も
                決まっていないので、いきなり表を出しても意味がない。
              */}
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

/* ---------- 結合ノードのフォーム ---------- */

/**
 * 結合の条件は「左の列 = 右の列」。どちらの列が選べるかは接続で決まるので、
 * 左右それぞれの上流を合成して列を取る（画面で推測しない）。
 */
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
    // graph は編集のたびに変わる。接続が変わったときだけ引き直す。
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

/* ---------- リポジトリ（保存済みパイプラインのフォルダブラウザ） ---------- */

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
