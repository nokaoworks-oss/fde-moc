"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Database,
  Filter,
  Type as TypeIcon,
  Sigma,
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
  Columns3,
  PenLine,
  ArrowUpDown,
  CopyMinus,
  Hash,
  ShieldOff,
  Calculator,
  CaseSensitive,
  Calendar,
  Braces,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ComputeEditor, COMPARE_OPS } from "@/components/formula-editor";
import { StyledSelect } from "@/components/ui/styled-select";
import { Badge } from "@/components/ui/badge";
import type { AttributeType, TransformStep, TextFn, MathFn, DatePartFn } from "@/lib/ontology/schema";

type Column = { name: string; type: AttributeType };
type DsMeta = { id: string; name: string; columns: Column[]; rowCount: number; folder?: string };
type Step = TransformStep;
type SavedPipe = { id: string; label: string; source: string; steps: Step[]; outputDataset: string; folder: string };

const ATTR_TYPES = ["string", "number", "date", "boolean", "enum"];
const TYPE_LABEL: Record<string, string> = {
  string: "文字列", number: "数値",
  date: "日付", boolean: "真偽", enum: "選択肢",
};

let seq = 0;
const newNodeId = () => `n${Date.now().toString(36)}${seq++}`;

/** キャンバス上のデータセットノード（加工ノードは無い。ref=結合/ユニオン相手は破線表示）。 */
function SourceNode({ data, selected }: NodeProps) {
  const d = data as { label: string; ref?: boolean };
  return (
    <div
      className={
        "rounded-md border bg-card px-3 py-2 text-xs shadow-sm min-w-36 " +
        (d.ref ? "border-dashed border-muted-foreground/50 " : "") +
        (selected ? "border-primary ring-1 ring-primary" : "border-border")
      }
    >
      <Handle type="target" position={Position.Left} className="!bg-muted-foreground" />
      <div className="flex items-center gap-1.5">
        <Database className={"size-3.5 shrink-0 " + (d.ref ? "text-muted-foreground" : "text-primary")} />
        <span className="font-medium truncate">{d.label}</span>
      </div>
      <div className="text-[10px] text-muted-foreground mt-0.5">{d.ref ? "結合/ユニオン相手" : "データセット"}</div>
      <Handle type="source" position={Position.Right} className="!bg-primary" />
    </div>
  );
}
const nodeTypes = { source: SourceNode };

/**
 * パイプラインエディタ。キャンバスにはデータセットノードのみを置き、ノードを選択すると
 * 下部の「加工エディタ」で 絞込/型変換/集計/結合/ユニオン のステップを積んで新データセットを作る。
 * 結合・ユニオンした相手データセットはキャンバスに破線ノード＋辺で表示（つながりを可視化）。
 * 「リポジトリ」から保存済みパイプラインをフォルダ構造で選び、編集を再開できる。
 */
export function PipelineEditor() {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [datasets, setDatasets] = useState<DsMeta[]>([]);
  const [pipes, setPipes] = useState<SavedPipe[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stepsByNode, setStepsByNode] = useState<Record<string, Step[]>>({});
  const [seenCols, setSeenCols] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ name: string; updated: boolean } | null>(null);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [repoOpen, setRepoOpen] = useState(false);
  const [srcPreview, setSrcPreview] = useState<{ columns: Column[]; rows: Record<string, unknown>[] } | null>(null);
  const [srcLoading, setSrcLoading] = useState(false);

  async function loadAll() {
    const [d, reg] = await Promise.all([
      fetch("/api/datasets").then((r) => r.json()),
      fetch("/api/registry").then((r) => r.json()),
    ]);
    const dss: DsMeta[] = d.datasets ?? [];
    setDatasets(dss);
    const folderOf = new Map(dss.map((x) => [x.id, x.folder ?? ""]));
    setPipes(
      (reg.pipelines ?? [])
        .filter((p: { kind: string }) => p.kind === "steps")
        .map((p: { id: string; label: string; source: string; steps: Step[]; output: { dataset: string } }) => ({
          id: p.id,
          label: p.label,
          source: p.source,
          steps: p.steps,
          outputDataset: p.output.dataset,
          folder: folderOf.get(p.output.dataset) ?? "",
        })),
    );
  }
  useEffect(() => {
    // 非同期 fetch 後に setState するため実際には同期ではない（誤検知のため抑制）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAll().catch(() => {});
  }, []);

  const dsById = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);
  const selectedNode = nodes.find((n) => n.id === selectedId);
  const sourceDsId = selectedNode ? (selectedNode.data as { dataset: string }).dataset : "";
  const steps = useMemo(
    () => (selectedId ? stepsByNode[selectedId] ?? [] : []),
    [selectedId, stepsByNode],
  );

  const columns = useMemo(() => {
    const base = sourceDsId ? dsById.get(sourceDsId)?.columns.map((c) => c.name) ?? [] : [];
    return Array.from(new Set([...base, ...seenCols]));
  }, [sourceDsId, seenCols, dsById]);

  // 結合/ユニオン相手を破線ノード＋辺としてキャンバスに反映（React Flow に計測させ辺を描画させる）
  useEffect(() => {
    const refs = (selectedId ? stepsByNode[selectedId] ?? [] : [])
      .map((s, i) => (s.op === "join" || s.op === "union") && s.dataset ? { ds: s.dataset, op: s.op, i } : null)
      .filter((x): x is { ds: string; op: "join" | "union"; i: number } => x !== null);
    setNodes((prev) => {
      const userNodes = prev.filter((n) => !n.id.startsWith("ref:"));
      const sel = userNodes.find((n) => n.id === selectedId);
      if (!sel) return userNodes;
      const refNodes: Node[] = refs.map((r, k) => ({
        id: `ref:${sel.id}:${r.i}`,
        type: "source",
        draggable: false,
        selectable: false,
        position: { x: sel.position.x - 240, y: sel.position.y + k * 96 },
        width: 160,
        height: 52,
        measured: { width: 160, height: 52 },
        data: { label: dsById.get(r.ds)?.name ?? r.ds, ref: true },
      }));
      return [...userNodes, ...refNodes];
    });
    setEdges(
      selectedId
        ? refs.map((r) => ({
            id: `e:ref:${selectedId}:${r.i}`,
            source: `ref:${selectedId}:${r.i}`,
            target: selectedId,
            label: r.op === "join" ? "結合" : "ユニオン",
            animated: true,
            markerEnd: { type: MarkerType.ArrowClosed },
          }))
        : [],
    );
  }, [selectedId, stepsByNode, dsById, setNodes, setEdges]);

  function addNode(ds: DsMeta) {
    const id = newNodeId();
    setNodes((ns) => [
      ...ns,
      { id, type: "source", position: { x: 60 + ns.length * 40, y: 60 + ns.length * 30 }, width: 160, height: 52, measured: { width: 160, height: 52 }, data: { label: ds.name, dataset: ds.id } },
    ]);
    setStepsByNode((m) => ({ ...m, [id]: [] }));
    setEditingId(null); // 新規データセット＝新規パイプライン
    setName("");
    setSelectedId(id);
  }

  function selectNode(id: string) {
    setSelectedId(id);
    setSeenCols([]);
    setSaved(null);
    setError("");
    setSrcPreview(null);
  }

  function loadPipeline(p: SavedPipe) {
    const id = newNodeId();
    const label = dsById.get(p.source)?.name ?? p.source;
    setNodes([{ id, type: "source", position: { x: 320, y: 80 }, width: 160, height: 52, measured: { width: 160, height: 52 }, data: { label, dataset: p.source } }]);
    setStepsByNode({ [id]: p.steps });
    setSelectedId(id);
    setEditingId(p.id);
    setName(p.label);
    setSeenCols([]);
    setSaved(null);
    setError("");
    setRepoOpen(false);
  }

  async function loadSrcPreview() {
    if (!sourceDsId) return;
    setSrcLoading(true);
    try {
      const res = await fetch(`/api/datasets/${sourceDsId}`);
      const data = await res.json();
      const cols: Column[] = data.meta?.columns ?? data.columns ?? [];
      if (res.ok && cols.length > 0) {
        setSrcPreview({ columns: cols, rows: data.rows ?? [] });
        setSeenCols((p) => Array.from(new Set([...p, ...cols.map((c) => c.name)])));
      }
    } finally {
      setSrcLoading(false);
    }
  }

  function setSteps(next: Step[]) {
    if (selectedId) setStepsByNode((m) => ({ ...m, [selectedId]: next }));
  }
  function addStep(op: Step["op"]) {
    const blank: Record<Step["op"], Step> = {
      filter: { op: "filter", where: [{ column: "", op: "eq", value: "" }], match: "all" },
      cast: { op: "cast", casts: [{ column: "", type: "string" }] },
      aggregate: { op: "aggregate", groupBy: [], aggregations: [{ fn: "count", name: "件数" }] },
      join: { op: "join", dataset: "", kind: "left", on: [{ left: "", right: "" }] },
      union: { op: "union", dataset: "" },
      select: { op: "select", columns: [] },
      rename: { op: "rename", renames: [{ from: "", to: "" }] },
      sort: { op: "sort", by: [{ column: "", order: "asc" }] },
      deduplicate: { op: "deduplicate", columns: [] },
      limit: { op: "limit", count: 100 },
      fillNull: { op: "fillNull", fills: [{ column: "", value: "" }] },
      compute: { op: "compute", name: "", formula: { kind: "value", value: "" } },
      text: { op: "text", fn: "trim", column: "", output: "", arg1: "", arg2: "" },
      math: { op: "math", fn: "round", column: "", output: "", precision: 0 },
      dateExtract: { op: "dateExtract", fn: "year", column: "", output: "" },
    };
    setSteps([...steps, blank[op]]);
  }

  async function save() {
    if (!selectedId || !name.trim()) {
      setError("出力データセット名と対象ノードが必要です。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/pipelines/steps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: sourceDsId, steps, name: name.trim(), editId: editingId ?? undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error ?? "保存に失敗しました");
        return;
      }
      setSaved({ name: name.trim(), updated: !!editingId });
      if (!editingId && data.dataset?.id) {
        // 新規保存後は以後この定義を編集対象にする
        setEditingId(data.dataset.pipelineId ?? null);
      }
      await loadAll();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] gap-3">
      {/* ツールバー */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Button size="sm" variant="outline" onClick={() => { setAddOpen((v) => !v); setRepoOpen(false); }}>
            <Plus className="size-4" /> データセットを追加
          </Button>
          {addOpen && (
            <div className="absolute z-30 mt-1 w-60 rounded-md border bg-popover shadow-lg p-1">
              <div className="px-2 py-1 text-[10px] text-muted-foreground">データセット</div>
              <div className="max-h-56 overflow-auto">
                {datasets.map((d) => (
                  <button key={d.id} onClick={() => { addNode(d); setAddOpen(false); }} className="block w-full text-left px-2 py-1 text-sm hover:bg-accent rounded">
                    {d.name}
                  </button>
                ))}
                {datasets.length === 0 && <div className="px-2 py-1 text-xs text-muted-foreground">データセットがありません</div>}
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          <Button size="sm" variant="outline" onClick={() => { setRepoOpen((v) => !v); setAddOpen(false); }}>
            <FolderTree className="size-4" /> リポジトリ
          </Button>
          {repoOpen && (
            <RepoBrowser pipes={pipes} onOpen={loadPipeline} onClose={() => setRepoOpen(false)} />
          )}
        </div>

        {editingId && (
          <Badge variant="secondary" className="text-[10px]">編集中: 既存パイプラインを更新します</Badge>
        )}
        <span className="ml-auto text-xs text-muted-foreground">データセットノードを選ぶと下部で加工できます</span>
      </div>

      {saved && (
        <div className="rounded-md border border-primary/40 bg-card px-4 py-2 text-sm flex items-center gap-2">
          <Badge variant="secondary" className="text-[10px]">{saved.updated ? "更新完了" : "保存完了"}</Badge>
          「{saved.name}」を出力データセットとして{saved.updated ? "更新" : "保存"}しました。元データ更新時に自動で再計算されます。
          <a href="/datasets" className="text-primary underline underline-offset-2">データセットで確認</a>
        </div>
      )}

      {/* キャンバス */}
      <div className="flex-1 min-h-52 rounded-lg border overflow-hidden">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, n) => { if (!n.id.startsWith("ref:")) selectNode(n.id); }}
          onPaneClick={() => setSelectedId(null)}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background color="var(--border)" gap={16} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      {/* 下部: 選択ノードの加工エディタ */}
      {selectedNode && (
        <div className="rounded-lg border bg-card flex flex-col max-h-[46vh]">
          <div className="flex items-center justify-between px-4 py-2 border-b shrink-0">
            <div className="text-sm font-medium flex items-center gap-2">
              <Database className="size-4 text-primary" />
              {(selectedNode.data as { label: string }).label}
              <span className="text-muted-foreground font-normal">の加工</span>
              <StepPicker onAdd={addStep} />
            </div>
            <div className="flex items-center gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="出力データセット名" className="h-8 w-52" />
              <Button size="sm" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                {editingId ? "更新して保存" : "データセットとして保存"}
              </Button>
              <button onClick={() => setSelectedId(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-3 overflow-auto">
            {/* ソースデータのプレビュー */}
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadSrcPreview} disabled={srcLoading}>
                {srcLoading ? <Loader2 className="size-4 animate-spin" /> : <Table2 className="size-4" />}
                元データを表示
              </Button>
              {srcPreview && (
                <span className="text-xs text-muted-foreground">{srcPreview.rows.length} 行</span>
              )}
            </div>
            {srcPreview && <PreviewTable columns={srcPreview.columns} rows={srcPreview.rows} />}

            {steps.map((step, i) => (
              <StepCard
                key={i}
                index={i}
                step={step}
                columns={columns}
                datasets={datasets}
                dsById={dsById}
                source={sourceDsId}
                allSteps={steps}
                onChange={(next) => setSteps(steps.map((s, j) => (j === i ? next : s)))}
                onRemove={() => setSteps(steps.filter((_, j) => j !== i))}
                onColumns={(cols) => setSeenCols((p) => Array.from(new Set([...p, ...cols])))}
              />
            ))}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- リポジトリ（保存済みパイプラインのフォルダブラウザ） ---------- */

type PipeFolder = { name: string; path: string; folders: PipeFolder[]; pipes: SavedPipe[] };

function buildPipeTree(pipes: SavedPipe[]): PipeFolder {
  const root: PipeFolder = { name: "", path: "", folders: [], pipes: [] };
  const child = (parent: PipeFolder, nm: string, path: string) => {
    let n = parent.folders.find((f) => f.name === nm);
    if (!n) { n = { name: nm, path, folders: [], pipes: [] }; parent.folders.push(n); }
    return n;
  };
  for (const p of pipes) {
    let cur = root; let path = "";
    for (const s of (p.folder ?? "").split("/").map((x) => x.trim()).filter(Boolean)) {
      path = path ? `${path}/${s}` : s;
      cur = child(cur, s, path);
    }
    cur.pipes.push(p);
  }
  return root;
}

function RepoBrowser({ pipes, onOpen, onClose }: { pipes: SavedPipe[]; onOpen: (p: SavedPipe) => void; onClose: () => void }) {
  const tree = useMemo(() => buildPipeTree(pipes), [pipes]);
  return (
    <div className="absolute z-30 mt-1 w-80 rounded-md border bg-popover shadow-lg">
      <div className="flex items-center justify-between px-3 py-2 border-b">
        <span className="text-xs font-medium">保存済みパイプライン（編集再開）</span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
      </div>
      <div className="max-h-72 overflow-auto p-1">
        {pipes.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground text-center">保存済みパイプラインがありません</div>
        ) : (
          <PipeTree node={tree} depth={0} onOpen={onOpen} />
        )}
      </div>
    </div>
  );
}

function PipeTree({ node, depth, onOpen }: { node: PipeFolder; depth: number; onOpen: (p: SavedPipe) => void }) {
  return (
    <div>
      {node.folders.map((f) => (
        <PipeFolderBranch key={f.path} node={f} depth={depth} onOpen={onOpen} />
      ))}
      {node.pipes.map((p) => (
        <button
          key={p.id}
          onClick={() => onOpen(p)}
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs hover:bg-accent"
        >
          <Table2 className="size-3.5 shrink-0 text-primary" />
          <span className="truncate">{p.label}</span>
          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{p.steps.length}加工</span>
        </button>
      ))}
    </div>
  );
}

function PipeFolderBranch({ node, depth, onOpen }: { node: PipeFolder; depth: number; onOpen: (p: SavedPipe) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} style={{ paddingLeft: `${depth * 14 + 4}px` }} className="flex w-full items-center gap-1 rounded py-1 pr-2 text-left text-xs font-medium hover:bg-accent">
        {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
        {open ? <FolderOpen className="size-3.5 shrink-0 text-primary" /> : <Folder className="size-3.5 shrink-0 text-primary" />}
        <span className="truncate">{node.name}</span>
      </button>
      {open && <PipeTree node={node} depth={depth + 1} onOpen={onOpen} />}
    </div>
  );
}

/* ---------- 加工ステップ ---------- */

const STEP_CATEGORIES = ["行操作", "列操作", "関数", "結合・集計"] as const;
const STEP_ORDER: Step["op"][] = [
  "filter", "sort", "deduplicate", "limit",
  "select", "rename", "cast", "fillNull", "compute",
  "text", "math", "dateExtract",
  "aggregate", "join", "union",
];

function StepPicker({ onAdd }: { onAdd: (op: Step["op"]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const filtered = useMemo(() => {
    if (!q.trim()) return STEP_ORDER;
    const lc = q.toLowerCase();
    return STEP_ORDER.filter((op) => {
      const m = STEP_META[op];
      return m.label.toLowerCase().includes(lc)
        || m.category.toLowerCase().includes(lc)
        || m.keywords.toLowerCase().includes(lc);
    });
  }, [q]);

  const grouped = useMemo(() => {
    const map = new Map<string, Step["op"][]>();
    for (const cat of STEP_CATEGORIES) map.set(cat, []);
    for (const op of filtered) {
      const cat = STEP_META[op].category;
      map.get(cat)?.push(op);
    }
    return [...map.entries()].filter(([, ops]) => ops.length > 0);
  }, [filtered]);

  return (
    <div className="relative">
      <Button variant="outline" size="sm" onClick={() => { setOpen((v) => !v); setQ(""); }}>
        <Plus className="size-4" /> 加工を追加
      </Button>
      {open && (
        <div className="absolute z-30 top-full mt-1 w-72 rounded-md border bg-popover shadow-lg">
          <div className="p-2 border-b">
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="加工を検索…"
              className="h-8 text-sm"
              onKeyDown={(e) => {
                if (e.key === "Escape") { setOpen(false); setQ(""); }
                if (e.key === "Enter" && filtered.length > 0) {
                  onAdd(filtered[0]);
                  setOpen(false);
                  setQ("");
                }
              }}
            />
          </div>
          <div className="max-h-64 overflow-auto p-1">
            {grouped.length === 0 && (
              <div className="px-3 py-2 text-xs text-muted-foreground text-center">該当する加工がありません</div>
            )}
            {grouped.map(([cat, ops]) => (
              <div key={cat}>
                <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{cat}</div>
                {ops.map((op) => {
                  const m = STEP_META[op];
                  return (
                    <button
                      key={op}
                      onClick={() => { onAdd(op); setOpen(false); setQ(""); }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent text-left"
                    >
                      <m.icon className="size-4 shrink-0 text-muted-foreground" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const STEP_META: Record<Step["op"], { icon: typeof Filter; label: string; category: string; keywords: string }> = {
  filter: { icon: Filter, label: "絞込（フィルタ）", category: "行操作", keywords: "filter where 条件 抽出" },
  sort: { icon: ArrowUpDown, label: "ソート", category: "行操作", keywords: "sort order 並び替え 順" },
  deduplicate: { icon: CopyMinus, label: "重複除去", category: "行操作", keywords: "distinct unique 一意 重複" },
  limit: { icon: Hash, label: "行数制限", category: "行操作", keywords: "limit top head 先頭" },
  select: { icon: Columns3, label: "列の選択・並替", category: "列操作", keywords: "select column pick 選択 並替 削除" },
  rename: { icon: PenLine, label: "列名変更", category: "列操作", keywords: "rename alias 名前 変更" },
  cast: { icon: TypeIcon, label: "型変換", category: "列操作", keywords: "cast convert type 変換 文字列 数値 日付" },
  fillNull: { icon: ShieldOff, label: "NULL埋め", category: "列操作", keywords: "coalesce null default 空 欠損 補完" },
  compute: { icon: Braces, label: "計算列を作る", category: "列操作", keywords: "expression formula 式 計算 追加 場合分け" },
  text: { icon: CaseSensitive, label: "テキスト関数", category: "関数", keywords: "trim upper lower replace substring concat 文字列 テキスト" },
  math: { icon: Calculator, label: "数値関数", category: "関数", keywords: "round abs ceil floor 四捨五入 絶対値 切上 切捨" },
  dateExtract: { icon: Calendar, label: "日付部分の抽出", category: "関数", keywords: "year month day 年 月 日 曜日" },
  aggregate: { icon: Sigma, label: "集計", category: "結合・集計", keywords: "group sum avg count min max 合計 平均 件数" },
  join: { icon: GitMerge, label: "結合（JOIN）", category: "結合・集計", keywords: "join merge left inner 結合 マージ" },
  union: { icon: Rows3, label: "ユニオン", category: "結合・集計", keywords: "union append 縦積み 結合" },
};

function StepCard({
  index, step, columns, datasets, dsById, source, allSteps, onChange, onRemove, onColumns,
}: {
  index: number;
  step: Step;
  columns: string[];
  datasets: DsMeta[];
  dsById: Map<string, DsMeta>;
  source: string;
  allSteps: Step[];
  onChange: (next: Step) => void;
  onRemove: () => void;
  onColumns: (cols: string[]) => void;
}) {
  const meta = STEP_META[step.op];
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ columns: Column[]; rows: Record<string, unknown>[] } | null>(null);
  const [err, setErr] = useState("");

  async function showData() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/pipelines/steps/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, steps: allSteps, upto: index + 1 }),
      });
      const data = await res.json();
      if (data.ok) {
        setPreview(data);
        onColumns((data.columns as Column[]).map((c) => c.name));
      } else setErr(data.error ?? "プレビューに失敗しました");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-md border">
      <div className="flex items-center gap-2 px-3 py-2 border-b">
        <meta.icon className="size-4 text-primary" />
        <span className="text-sm font-medium">{index + 1}. {meta.label}</span>
        <Button variant="outline" size="sm" className="ml-auto" onClick={showData} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Table2 className="size-4" />}
          この段階を表示
        </Button>
        <button className="text-muted-foreground hover:text-destructive" onClick={onRemove} title="削除">
          <Trash2 className="size-4" />
        </button>
      </div>
      <div className="p-3 space-y-2">
        {step.op === "filter" && <FilterEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "cast" && <CastEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "aggregate" && <AggregateEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "join" && <JoinEditor step={step} columns={columns} datasets={datasets} dsById={dsById} onChange={onChange} />}
        {step.op === "union" && <UnionEditor step={step} datasets={datasets} onChange={onChange} />}
        {step.op === "select" && <SelectEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "rename" && <RenameEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "sort" && <SortEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "deduplicate" && <DeduplicateEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "limit" && <LimitEditor step={step} onChange={onChange} />}
        {step.op === "fillNull" && <FillNullEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "compute" && (
          <ComputeEditor
            name={step.name}
            formula={step.formula}
            columns={columns}
            onChange={(n) => onChange({ ...step, ...n })}
          />
        )}
        {step.op === "text" && <TextEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "math" && <MathEditor step={step} columns={columns} onChange={onChange} />}
        {step.op === "dateExtract" && <DateExtractEditor step={step} columns={columns} onChange={onChange} />}
        {err && <p className="text-xs text-destructive">{err}</p>}
        {preview && <PreviewTable columns={preview.columns} rows={preview.rows} />}
      </div>
    </div>
  );
}

function FilterEditor({ step, columns, onChange }: { step: Extract<Step, { op: "filter" }>; columns: string[]; onChange: (s: Step) => void }) {
  // 演算子は絞り込み・検証と共通（COMPARE_OPS）。ここだけ 3 種類しか無いと
  // 「検証では書ける条件が加工では書けない」ことになる。
  type Where = Extract<Step, { op: "filter" }>["where"][number];
  const set = (i: number, patch: Partial<Where>) =>
    onChange({ ...step, where: step.where.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">つなぎ方</span>
        <div className="w-52">
          <StyledSelect
            value={step.match ?? "all"}
            onChange={(v) => onChange({ ...step, match: v as "all" | "any" })}
            options={[
              ["all", "すべてに当てはまる（かつ）"],
              ["any", "いずれかに当てはまる（または）"],
            ]}
          />
        </div>
      </div>
      {step.where.map((w, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr]">
          <Select value={w.column} onChange={(v) => set(i, { column: v })} options={colOpts(columns)} />
          <Select value={w.op} onChange={(v) => set(i, { op: v as Where["op"] })} options={COMPARE_OPS} />
          {w.op === "empty" || w.op === "notEmpty" ? (
            <div className="text-xs text-muted-foreground self-center">値は不要です</div>
          ) : (
            <Input value={w.value} onChange={(e) => set(i, { value: e.target.value })} placeholder="値" className="h-9" />
          )}
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, where: [...step.where, { column: "", op: "eq", value: "" }] })} label="条件を追加" />
    </div>
  );
}

function CastEditor({ step, columns, onChange }: { step: Extract<Step, { op: "cast" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      {step.casts.map((c, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-2">
          <Select value={c.column} onChange={(v) => onChange({ ...step, casts: step.casts.map((x, j) => (j === i ? { ...x, column: v } : x)) })} options={colOpts(columns)} />
          <Select value={c.type} onChange={(v) => onChange({ ...step, casts: step.casts.map((x, j) => (j === i ? { ...x, type: v as AttributeType } : x)) })} options={ATTR_TYPES.map((t) => [t, TYPE_LABEL[t]] as [string, string])} />
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, casts: [...step.casts, { column: "", type: "string" }] })} label="型変換を追加" />
    </div>
  );
}

function AggregateEditor({ step, columns, onChange }: { step: Extract<Step, { op: "aggregate" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      <div>
        <div className="text-xs text-muted-foreground mb-1">グループ化キー</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {step.groupBy.map((g, i) => (
            <Select key={i} value={g} onChange={(v) => onChange({ ...step, groupBy: step.groupBy.map((x, j) => (j === i ? v : x)) })} options={colOpts(columns)} />
          ))}
          <MiniAdd onClick={() => onChange({ ...step, groupBy: [...step.groupBy, ""] })} label="キーを追加" />
        </div>
      </div>
      <div>
        <div className="text-xs text-muted-foreground mb-1">集計</div>
        {step.aggregations.map((a, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[7rem_1fr_1fr] mb-2">
            <Select value={a.fn} onChange={(v) => onChange({ ...step, aggregations: step.aggregations.map((x, j) => (j === i ? { ...x, fn: v as typeof x.fn } : x)) })} options={[["count", "件数"], ["sum", "合計"], ["avg", "平均"], ["min", "最小"], ["max", "最大"]]} />
            <Select value={a.column ?? ""} onChange={(v) => onChange({ ...step, aggregations: step.aggregations.map((x, j) => (j === i ? { ...x, column: v || undefined } : x)) })} options={[["", "（count は列不要）"], ...colOpts(columns).slice(1)]} />
            <Input value={a.name} onChange={(e) => onChange({ ...step, aggregations: step.aggregations.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="出力名" className="h-9" />
          </div>
        ))}
        <MiniAdd onClick={() => onChange({ ...step, aggregations: [...step.aggregations, { fn: "count", name: "件数" }] })} label="集計を追加" />
      </div>
    </div>
  );
}

function JoinEditor({ step, columns, datasets, dsById, onChange }: { step: Extract<Step, { op: "join" }>; columns: string[]; datasets: DsMeta[]; dsById: Map<string, DsMeta>; onChange: (s: Step) => void }) {
  const rightCols = step.dataset ? dsById.get(step.dataset)?.columns.map((c) => c.name) ?? [] : [];
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={step.kind} onChange={(v) => onChange({ ...step, kind: v as "inner" | "left" })} options={[["left", "左外部結合 (LEFT JOIN)"], ["inner", "内部結合 (INNER JOIN)"]]} />
        <Select value={step.dataset} onChange={(v) => onChange({ ...step, dataset: v })} options={[["", "（結合するデータセット）"], ...datasets.map((d) => [d.id, d.name] as [string, string])]} />
      </div>
      {step.on.map((o, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] items-center">
          <Select value={o.left} onChange={(v) => onChange({ ...step, on: step.on.map((x, j) => (j === i ? { ...x, left: v } : x)) })} options={colOpts(columns)} />
          <span className="text-xs text-muted-foreground px-1">=</span>
          <Select value={o.right} onChange={(v) => onChange({ ...step, on: step.on.map((x, j) => (j === i ? { ...x, right: v } : x)) })} options={colOpts(rightCols)} />
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, on: [...step.on, { left: "", right: "" }] })} label="結合キーを追加" />
    </div>
  );
}

function UnionEditor({ step, datasets, onChange }: { step: Extract<Step, { op: "union" }>; datasets: DsMeta[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">縦積みするデータセット（列名で整列）</div>
      <Select value={step.dataset} onChange={(v) => onChange({ ...step, dataset: v })} options={[["", "（ユニオンするデータセット）"], ...datasets.map((d) => [d.id, d.name] as [string, string])]} />
    </div>
  );
}

/* ---------- 新規加工ステップ ---------- */

function SelectEditor({ step, columns, onChange }: { step: Extract<Step, { op: "select" }>; columns: string[]; onChange: (s: Step) => void }) {
  const toggle = (col: string) => {
    const cur = step.columns;
    onChange({ ...step, columns: cur.includes(col) ? cur.filter((c) => c !== col) : [...cur, col] });
  };
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">残す列を選択（順序はそのまま出力に反映）</div>
      <div className="flex flex-wrap gap-1.5">
        {columns.filter((c) => c).map((c) => (
          <button key={c} onClick={() => toggle(c)} className={"rounded-full border px-2.5 py-0.5 text-xs " + (step.columns.includes(c) ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent")}>
            {c}
          </button>
        ))}
      </div>
      {step.columns.length > 0 && (
        <div className="text-[10px] text-muted-foreground mt-1">選択中: {step.columns.join(", ")}</div>
      )}
    </div>
  );
}

function RenameEditor({ step, columns, onChange }: { step: Extract<Step, { op: "rename" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      {step.renames.map((r, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] items-center">
          <Select value={r.from} onChange={(v) => onChange({ ...step, renames: step.renames.map((x, j) => (j === i ? { ...x, from: v } : x)) })} options={colOpts(columns)} />
          <span className="text-xs text-muted-foreground px-1">→</span>
          <Input value={r.to} onChange={(e) => onChange({ ...step, renames: step.renames.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)) })} placeholder="新しい列名" className="h-9" />
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, renames: [...step.renames, { from: "", to: "" }] })} label="列名変更を追加" />
    </div>
  );
}

function SortEditor({ step, columns, onChange }: { step: Extract<Step, { op: "sort" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      {step.by.map((b, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem]">
          <Select value={b.column} onChange={(v) => onChange({ ...step, by: step.by.map((x, j) => (j === i ? { ...x, column: v } : x)) })} options={colOpts(columns)} />
          <Select value={b.order} onChange={(v) => onChange({ ...step, by: step.by.map((x, j) => (j === i ? { ...x, order: v as "asc" | "desc" } : x)) })} options={[["asc", "昇順 ↑"], ["desc", "降順 ↓"]]} />
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, by: [...step.by, { column: "", order: "asc" }] })} label="ソートキーを追加" />
    </div>
  );
}

function DeduplicateEditor({ step, columns, onChange }: { step: Extract<Step, { op: "deduplicate" }>; columns: string[]; onChange: (s: Step) => void }) {
  const toggle = (col: string) => {
    const cur = step.columns;
    onChange({ ...step, columns: cur.includes(col) ? cur.filter((c) => c !== col) : [...cur, col] });
  };
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">重複判定に使う列（未選択＝全列で完全一致）</div>
      <div className="flex flex-wrap gap-1.5">
        {columns.filter((c) => c).map((c) => (
          <button key={c} onClick={() => toggle(c)} className={"rounded-full border px-2.5 py-0.5 text-xs " + (step.columns.includes(c) ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent")}>
            {c}
          </button>
        ))}
      </div>
      {step.columns.length === 0 && (
        <div className="text-[10px] text-muted-foreground">全列で完全一致する行を除去します</div>
      )}
    </div>
  );
}

function LimitEditor({ step, onChange }: { step: Extract<Step, { op: "limit" }>; onChange: (s: Step) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">先頭</span>
      <Input type="number" min={1} value={step.count} onChange={(e) => onChange({ ...step, count: Math.max(1, parseInt(e.target.value) || 1) })} className="h-9 w-28" />
      <span className="text-xs text-muted-foreground">行を取得</span>
    </div>
  );
}

function FillNullEditor({ step, columns, onChange }: { step: Extract<Step, { op: "fillNull" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      {step.fills.map((f, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr]">
          <Select value={f.column} onChange={(v) => onChange({ ...step, fills: step.fills.map((x, j) => (j === i ? { ...x, column: v } : x)) })} options={colOpts(columns)} />
          <Input value={f.value} onChange={(e) => onChange({ ...step, fills: step.fills.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} placeholder="NULLの代わりに入れる値" className="h-9" />
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, fills: [...step.fills, { column: "", value: "" }] })} label="列を追加" />
    </div>
  );
}


const TEXT_FN_OPTS: [string, string][] = [
  ["trim", "trim — 前後の空白除去"],
  ["upper", "upper — 大文字化"],
  ["lower", "lower — 小文字化"],
  ["left", "left(n) — 左からn文字"],
  ["right", "right(n) — 右からn文字"],
  ["substring", "substring(start, len)"],
  ["replace", "replace(検索, 置換)"],
  ["length", "length — 文字数"],
  ["concat", "concat — 文字列結合"],
];

function TextEditor({ step, columns, onChange }: { step: Extract<Step, { op: "text" }>; columns: string[]; onChange: (s: Step) => void }) {
  const needsArg1 = ["left", "right", "substring", "replace", "concat"].includes(step.fn);
  const needsArg2 = ["substring", "replace"].includes(step.fn);
  const arg1Label: Record<string, string> = { left: "文字数", right: "文字数", substring: "開始位置", replace: "検索文字列", concat: "結合する文字列" };
  const arg2Label: Record<string, string> = { substring: "長さ", replace: "置換文字列" };
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
        <Select value={step.fn} onChange={(v) => onChange({ ...step, fn: v as TextFn })} options={TEXT_FN_OPTS} />
        <Select value={step.column} onChange={(v) => onChange({ ...step, column: v })} options={colOpts(columns)} />
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
        <div>
          <div className="text-xs text-muted-foreground mb-1">出力列名（空＝上書き）</div>
          <Input value={step.output} onChange={(e) => onChange({ ...step, output: e.target.value })} placeholder={step.column || "（元の列に上書き）"} className="h-9" />
        </div>
        {needsArg1 && (
          <div>
            <div className="text-xs text-muted-foreground mb-1">{arg1Label[step.fn] ?? "引数1"}</div>
            <Input value={step.arg1} onChange={(e) => onChange({ ...step, arg1: e.target.value })} className="h-9" />
          </div>
        )}
      </div>
      {needsArg2 && (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
          <div>
            <div className="text-xs text-muted-foreground mb-1">{arg2Label[step.fn] ?? "引数2"}</div>
            <Input value={step.arg2} onChange={(e) => onChange({ ...step, arg2: e.target.value })} className="h-9" />
          </div>
        </div>
      )}
    </div>
  );
}

const MATH_FN_OPTS: [string, string][] = [
  ["round", "round — 四捨五入"],
  ["abs", "abs — 絶対値"],
  ["ceil", "ceil — 切り上げ"],
  ["floor", "floor — 切り捨て"],
];

function MathEditor({ step, columns, onChange }: { step: Extract<Step, { op: "math" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
        <Select value={step.fn} onChange={(v) => onChange({ ...step, fn: v as MathFn })} options={MATH_FN_OPTS} />
        <Select value={step.column} onChange={(v) => onChange({ ...step, column: v })} options={colOpts(columns)} />
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
        <div>
          <div className="text-xs text-muted-foreground mb-1">出力列名（空＝上書き）</div>
          <Input value={step.output} onChange={(e) => onChange({ ...step, output: e.target.value })} placeholder={step.column || "（元の列に上書き）"} className="h-9" />
        </div>
        {step.fn === "round" && (
          <div>
            <div className="text-xs text-muted-foreground mb-1">小数桁数</div>
            <Input type="number" min={0} value={step.precision} onChange={(e) => onChange({ ...step, precision: parseInt(e.target.value) || 0 })} className="h-9" />
          </div>
        )}
      </div>
    </div>
  );
}

const DATE_FN_OPTS: [string, string][] = [
  ["year", "year — 年"],
  ["month", "month — 月"],
  ["day", "day — 日"],
  ["dayofweek", "dayofweek — 曜日（0=日）"],
];

function DateExtractEditor({ step, columns, onChange }: { step: Extract<Step, { op: "dateExtract" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
        <Select value={step.fn} onChange={(v) => onChange({ ...step, fn: v as DatePartFn })} options={DATE_FN_OPTS} />
        <Select value={step.column} onChange={(v) => onChange({ ...step, column: v })} options={colOpts(columns)} />
      </div>
      <div>
        <div className="text-xs text-muted-foreground mb-1">出力列名</div>
        <Input value={step.output} onChange={(e) => onChange({ ...step, output: e.target.value })} placeholder={`${step.column || "列"}_${step.fn}`} className="h-9 w-60" />
      </div>
    </div>
  );
}

/* ---------- 表示部品 ---------- */

function PreviewTable({ columns, rows }: { columns: Column[]; rows: Record<string, unknown>[] }) {
  if (rows.length === 0) return <p className="text-xs text-muted-foreground">該当データがありません。</p>;
  return (
    <div className="overflow-auto rounded-md border max-h-56">
      <table className="w-full text-xs">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            {columns.map((c) => (
              <th key={c.name} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
                {c.name}
                <span className="ml-1 text-muted-foreground">{TYPE_LABEL[c.type]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 30).map((row, i) => (
            <tr key={i} className="border-t">
              {columns.map((c) => (
                <td key={c.name} className="px-2 py-1.5 whitespace-nowrap max-w-[16rem] truncate">
                  {String(row[c.name] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function colOpts(columns: string[]): [string, string][] {
  return [["", "（列を選択）"], ...columns.map((c) => [c, c] as [string, string])];
}

function MiniAdd({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <Plus className="size-3" /> {label}
    </button>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full h-9 rounded-md border bg-background px-2 text-sm">
      {options.map(([v, l]) => (
        <option key={v} value={v}>{l}</option>
      ))}
    </select>
  );
}
