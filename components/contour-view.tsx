"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Filter,
  GitMerge,
  Type as TypeIcon,
  Sigma,
  BarChart3,
  Table2,
  Play,
  Trash2,
  Save,
  Plus,
  Loader2,
  FolderOpen,
  Rows3,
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
import { Card, CardContent } from "@/components/ui/card";
import type { ContourStep, ContourChartStep, TransformStep, AttributeType, TextFn, MathFn, DatePartFn, ChartViz } from "@/lib/ontology/schema";
import { VIZ_LABEL_MAP, VizPicker, KvChartView, ScatterChart, StackedChart } from "@/components/chart-parts";
import { StyledSelect } from "@/components/ui/styled-select";
import { ComputeEditor, COMPARE_OPS } from "@/components/formula-editor";
import { generateId } from "@/lib/utils";

type Col = { name: string; type: string };
type Ds = { id: string; name: string; columns: Col[] };
type Saved = { id: string; label: string; source: string; steps: ContourStep[] };

const ATTR_TYPES = ["string", "number", "date", "boolean", "enum"];
const TYPE_LABEL: Record<string, string> = {
  string: "文字列", number: "数値",
  date: "日付", boolean: "真偽", enum: "選択肢",
};

function isChart(s: ContourStep): s is ContourChartStep {
  return "board" in s;
}

/* ---------- StepPicker（パイプラインと同一仕様） ---------- */

type StepOp = TransformStep["op"];

const STEP_CATEGORIES = ["行操作", "列操作", "関数", "結合・集計"] as const;
const STEP_ORDER: StepOp[] = [
  "filter", "sort", "deduplicate", "limit",
  "select", "rename", "cast", "fillNull", "compute",
  "text", "math", "dateExtract",
  "aggregate", "join", "union",
];

const STEP_META: Record<StepOp, { icon: typeof Filter; label: string; category: string; keywords: string }> = {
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

function StepPicker({ onAdd }: { onAdd: (op: StepOp) => void }) {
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
    const map = new Map<string, StepOp[]>();
    for (const cat of STEP_CATEGORIES) map.set(cat, []);
    for (const op of filtered) {
      const cat = STEP_META[op].category;
      map.get(cat)?.push(op);
    }
    return [...map.entries()].filter(([, ops]) => ops.length > 0);
  }, [filtered]);

  return (
    <div className="relative inline-block">
      <Button variant="outline" size="sm" onClick={() => { setOpen((v) => !v); setQ(""); }}>
        <Plus className="size-4" /> データ加工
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

/* ---------- メインコンポーネント ---------- */

export function ContourView({ datasets, saved }: { datasets: Ds[]; saved: Saved[] }) {
  const router = useRouter();
  const [source, setSource] = useState("");
  const [label, setLabel] = useState("");
  const [steps, setSteps] = useState<ContourStep[]>([]);
  const [seenCols, setSeenCols] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const dsById = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);

  const columns = useMemo(() => {
    const base = source ? dsById.get(source)?.columns.map((c) => c.name) ?? [] : [];
    return Array.from(new Set([...base, ...seenCols]));
  }, [source, seenCols, dsById]);

  function patch(i: number, next: ContourStep) {
    setSteps((s) => s.map((st, idx) => (idx === i ? next : st)));
  }
  function remove(i: number) {
    setSteps((s) => s.filter((_, idx) => idx !== i));
  }

  function addDataStep(op: StepOp) {
    const blank: Record<StepOp, TransformStep> = {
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
    setSteps((s) => [...s, blank[op]]);
  }

  function addChart() {
    setSteps((s) => [...s, { board: "chart", viz: "bar", groupBy: "", fn: "count" } as ContourChartStep]);
  }

  function loadSaved(c: Saved) {
    setSource(c.source);
    setLabel(c.label);
    setSteps(c.steps);
    setSeenCols([]);
    setMsg("");
  }

  async function save() {
    if (!label.trim() || !source) {
      setMsg("分析名と起点データセットが必要です。");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      const id = generateId("ct_");
      const res = await fetch("/api/defs/contour", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contour: { id, label, source, steps } }),
      });
      if (!res.ok) {
        setMsg("保存に失敗しました。");
        return;
      }
      setMsg("分析パスを定義として保存しました。");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">コンター（分析）</h1>
        <p className="text-sm text-muted-foreground mt-1">
          特定のデータセットを起点に、データ加工とグラフ化のステップを連ねて分析します。
        </p>
      </div>

      {saved.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            <FolderOpen className="size-4" /> 保存済みの分析:
          </span>
          {saved.map((c) => (
            <span key={c.id} className="inline-flex items-center rounded-full border text-xs">
              <button className="pl-3 pr-1 py-1 hover:text-foreground" onClick={() => loadSaved(c)}>
                {c.label}
              </button>
              <button
                className="pr-2 pl-1 py-1 text-muted-foreground hover:text-destructive"
                onClick={async () => {
                  await fetch(`/api/contour/${c.id}`, { method: "DELETE" });
                  router.refresh();
                }}
                title="削除"
              >
                <Trash2 className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* 起点データセット */}
      <Card>
        <CardContent className="py-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm block">
              <span className="text-xs text-muted-foreground">分析名</span>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="災害関連死_能登町_避難者IDを結合" />
            </label>
            <label className="space-y-1 text-sm block">
              <span className="text-xs text-muted-foreground">起点データセット</span>
              <StyledSelect
                value={source}
                onChange={(v) => {
                  setSource(v);
                  setSeenCols([]);
                }}
                options={[["", "（データセットを選択）"], ...datasets.map((d) => [d.id, d.name] as [string, string])]}
              />
            </label>
          </div>
        </CardContent>
      </Card>

      {!source ? (
        <p className="text-sm text-muted-foreground">起点データセットを選択すると、ステップを追加できます。</p>
      ) : (
        <>
          {steps.map((step, i) => (
            <BoardCard
              key={i}
              index={i}
              step={step}
              columns={columns}
              datasets={datasets}
              dsById={dsById}
              onChange={(next) => patch(i, next)}
              onRemove={() => remove(i)}
              buildPath={() => ({ source, steps })}
              onColumns={(cols) => setSeenCols((prev) => Array.from(new Set([...prev, ...cols])))}
            />
          ))}

          {/* ステップを追加 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">ステップを追加:</span>
            <StepPicker onAdd={addDataStep} />
            <Button variant="outline" size="sm" onClick={addChart}>
              <BarChart3 className="size-4" /> グラフ化
            </Button>
          </div>

          {/* 結果 / 保存 */}
          <Card>
            <CardContent className="py-4 flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">結果</span>
              <span className="text-xs text-muted-foreground">{steps.length} ステップ</span>
              <div className="ml-auto flex items-center gap-2">
                {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
                <Button size="sm" onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                  定義として保存
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

/* ---------- ステップカード ---------- */

function stepMeta(step: ContourStep): { icon: typeof Filter; label: string } {
  if (isChart(step)) return { icon: BarChart3, label: VIZ_LABEL_MAP[step.viz] ?? "グラフ化" };
  return STEP_META[step.op];
}

function BoardCard({
  index, step, columns, datasets, dsById, onChange, onRemove, buildPath, onColumns,
}: {
  index: number;
  step: ContourStep;
  columns: string[];
  datasets: Ds[];
  dsById: Map<string, Ds>;
  onChange: (next: ContourStep) => void;
  onRemove: () => void;
  buildPath: () => { source: string; steps: ContourStep[] };
  onColumns: (cols: string[]) => void;
}) {
  const meta = stepMeta(step);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ columns: Col[]; rows: Record<string, unknown>[]; rowCount: number; colCount: number } | null>(null);
  const [chart, setChart] = useState<ChartData | null>(null);
  const [error, setError] = useState("");

  async function showData() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/contour/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: buildPath(), upto: index + 1 }),
      });
      const data = await res.json();
      if (data.ok) {
        setPreview(data);
        onColumns((data.columns as Col[]).map((c) => c.name));
      } else setError(data.error ?? "プレビューに失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function drawChart() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/contour/chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: buildPath(), step: index }),
      });
      const data = await res.json();
      if (data.ok) setChart(data.data as ChartData);
      else setError(data.error ?? "グラフ化に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="py-4 space-y-3">
        <div className="flex items-center gap-2">
          <meta.icon className="size-4 text-primary" />
          <span className="text-sm font-medium">
            {index + 1}. {meta.label}
          </span>
          <button className="ml-auto text-muted-foreground hover:text-destructive" onClick={onRemove} title="ステップを削除">
            <Trash2 className="size-4" />
          </button>
        </div>

        {isChart(step) ? (
          <ChartEditor step={step} columns={columns} onChange={onChange} />
        ) : (
          <TransformStepEditor step={step} columns={columns} datasets={datasets} dsById={dsById} onChange={onChange} />
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={showData} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Table2 className="size-4" />}
            データを表示する
          </Button>
          {isChart(step) && (
            <Button variant="outline" size="sm" onClick={drawChart} disabled={busy}>
              <Play className="size-4" /> グラフを描画
            </Button>
          )}
          {preview && (
            <span className="text-xs text-muted-foreground">
              {preview.rowCount} 行 · {preview.colCount} 列
            </span>
          )}
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}
        {chart && isChart(step) && <ChartView data={chart} viz={step.viz} />}
        {preview && <PreviewTable columns={preview.columns} rows={preview.rows} />}
      </CardContent>
    </Card>
  );
}

/* ---------- データ加工エディタ（TransformStep dispatch） ---------- */

function TransformStepEditor({ step, columns, datasets, dsById, onChange }: {
  step: TransformStep;
  columns: string[];
  datasets: Ds[];
  dsById: Map<string, Ds>;
  onChange: (s: ContourStep) => void;
}) {
  const ch = onChange as (s: TransformStep) => void;
  switch (step.op) {
    case "filter": return <FilterEditor step={step} columns={columns} onChange={ch} />;
    case "cast": return <CastEditor step={step} columns={columns} onChange={ch} />;
    case "aggregate": return <AggregateEditor step={step} columns={columns} onChange={ch} />;
    case "join": return <JoinEditor step={step} columns={columns} datasets={datasets} dsById={dsById} onChange={ch} />;
    case "union": return <UnionEditor step={step} datasets={datasets} onChange={ch} />;
    case "select": return <SelectEditor step={step} columns={columns} onChange={ch} />;
    case "rename": return <RenameEditor step={step} columns={columns} onChange={ch} />;
    case "sort": return <SortEditor step={step} columns={columns} onChange={ch} />;
    case "deduplicate": return <DeduplicateEditor step={step} columns={columns} onChange={ch} />;
    case "limit": return <LimitEditor step={step} onChange={ch} />;
    case "fillNull": return <FillNullEditor step={step} columns={columns} onChange={ch} />;
    case "compute":
      return (
        <ComputeEditor
          name={step.name}
          formula={step.formula}
          columns={columns}
          onChange={(n) => ch({ ...step, ...n })}
        />
      );
    case "text": return <TextEditor step={step} columns={columns} onChange={ch} />;
    case "math": return <MathEditor step={step} columns={columns} onChange={ch} />;
    case "dateExtract": return <DateExtractEditor step={step} columns={columns} onChange={ch} />;
  }
}

/* ---------- 個別エディタ ---------- */

type Step = TransformStep;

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
          <StyledSelect value={w.column} onChange={(v) => set(i, { column: v })} options={colOpts(columns)} />
          <StyledSelect value={w.op} onChange={(v) => set(i, { op: v as Where["op"] })} options={COMPARE_OPS} />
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

function JoinEditor({ step, columns, datasets, dsById, onChange }: { step: Extract<Step, { op: "join" }>; columns: string[]; datasets: Ds[]; dsById: Map<string, Ds>; onChange: (s: Step) => void }) {
  const rightCols = step.dataset ? dsById.get(step.dataset)?.columns.map((c) => c.name) ?? [] : [];
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <StyledSelect value={step.kind} onChange={(v) => onChange({ ...step, kind: v as "inner" | "left" })} options={[["left", "左外部結合 (LEFT JOIN)"], ["inner", "内部結合 (INNER JOIN)"]]} />
        <StyledSelect value={step.dataset} onChange={(v) => onChange({ ...step, dataset: v })} options={[["", "（結合するデータセット）"], ...datasets.map((d) => [d.id, d.name] as [string, string])]} />
      </div>
      {step.on.map((o, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] items-center">
          <StyledSelect value={o.left} onChange={(v) => onChange({ ...step, on: step.on.map((x, j) => (j === i ? { ...x, left: v } : x)) })} options={colOpts(columns)} />
          <span className="text-xs text-muted-foreground px-1">=</span>
          <StyledSelect value={o.right} onChange={(v) => onChange({ ...step, on: step.on.map((x, j) => (j === i ? { ...x, right: v } : x)) })} options={colOpts(rightCols)} />
        </div>
      ))}
      <MiniAdd onClick={() => onChange({ ...step, on: [...step.on, { left: "", right: "" }] })} label="結合キーを追加" />
    </div>
  );
}

function CastEditor({ step, columns, onChange }: { step: Extract<Step, { op: "cast" }>; columns: string[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-2">
      {step.casts.map((c, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-2">
          <StyledSelect value={c.column} onChange={(v) => onChange({ ...step, casts: step.casts.map((x, j) => (j === i ? { ...x, column: v } : x)) })} options={colOpts(columns)} />
          <StyledSelect value={c.type} onChange={(v) => onChange({ ...step, casts: step.casts.map((x, j) => (j === i ? { ...x, type: v as AttributeType } : x)) })} options={ATTR_TYPES.map((t) => [t, TYPE_LABEL[t] ?? t] as [string, string])} />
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
            <StyledSelect key={i} value={g} onChange={(v) => onChange({ ...step, groupBy: step.groupBy.map((x, j) => (j === i ? v : x)) })} options={colOpts(columns)} />
          ))}
          <MiniAdd onClick={() => onChange({ ...step, groupBy: [...step.groupBy, ""] })} label="キーを追加" />
        </div>
      </div>
      <div>
        <div className="text-xs text-muted-foreground mb-1">集計</div>
        {step.aggregations.map((a, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[7rem_1fr_1fr] mb-2">
            <StyledSelect value={a.fn} onChange={(v) => onChange({ ...step, aggregations: step.aggregations.map((x, j) => (j === i ? { ...x, fn: v as typeof x.fn } : x)) })} options={[["count", "件数"], ["sum", "合計"], ["avg", "平均"], ["min", "最小"], ["max", "最大"]]} />
            <StyledSelect value={a.column ?? ""} onChange={(v) => onChange({ ...step, aggregations: step.aggregations.map((x, j) => (j === i ? { ...x, column: v || undefined } : x)) })} options={[["", "（count は列不要）"], ...colOpts(columns).slice(1)]} />
            <Input value={a.name} onChange={(e) => onChange({ ...step, aggregations: step.aggregations.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="出力名" className="h-9" />
          </div>
        ))}
        <MiniAdd onClick={() => onChange({ ...step, aggregations: [...step.aggregations, { fn: "count", name: "件数" }] })} label="集計を追加" />
      </div>
    </div>
  );
}

function UnionEditor({ step, datasets, onChange }: { step: Extract<Step, { op: "union" }>; datasets: Ds[]; onChange: (s: Step) => void }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">縦積みするデータセット（列名で整列）</div>
      <StyledSelect value={step.dataset} onChange={(v) => onChange({ ...step, dataset: v })} options={[["", "（ユニオンするデータセット）"], ...datasets.map((d) => [d.id, d.name] as [string, string])]} />
    </div>
  );
}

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
          <StyledSelect value={r.from} onChange={(v) => onChange({ ...step, renames: step.renames.map((x, j) => (j === i ? { ...x, from: v } : x)) })} options={colOpts(columns)} />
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
          <StyledSelect value={b.column} onChange={(v) => onChange({ ...step, by: step.by.map((x, j) => (j === i ? { ...x, column: v } : x)) })} options={colOpts(columns)} />
          <StyledSelect value={b.order} onChange={(v) => onChange({ ...step, by: step.by.map((x, j) => (j === i ? { ...x, order: v as "asc" | "desc" } : x)) })} options={[["asc", "昇順 ↑"], ["desc", "降順 ↓"]]} />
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
          <StyledSelect value={f.column} onChange={(v) => onChange({ ...step, fills: step.fills.map((x, j) => (j === i ? { ...x, column: v } : x)) })} options={colOpts(columns)} />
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
        <StyledSelect value={step.fn} onChange={(v) => onChange({ ...step, fn: v as TextFn })} options={TEXT_FN_OPTS} />
        <StyledSelect value={step.column} onChange={(v) => onChange({ ...step, column: v })} options={colOpts(columns)} />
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
        <StyledSelect value={step.fn} onChange={(v) => onChange({ ...step, fn: v as MathFn })} options={MATH_FN_OPTS} />
        <StyledSelect value={step.column} onChange={(v) => onChange({ ...step, column: v })} options={colOpts(columns)} />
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
        <StyledSelect value={step.fn} onChange={(v) => onChange({ ...step, fn: v as DatePartFn })} options={DATE_FN_OPTS} />
        <StyledSelect value={step.column} onChange={(v) => onChange({ ...step, column: v })} options={colOpts(columns)} />
      </div>
      <div>
        <div className="text-xs text-muted-foreground mb-1">出力列名</div>
        <Input value={step.output} onChange={(e) => onChange({ ...step, output: e.target.value })} placeholder={`${step.column || "列"}_${step.fn}`} className="h-9 w-60" />
      </div>
    </div>
  );
}

/* ---------- グラフ化エディタ ---------- */

const FN_OPTS: [string, string][] = [["count", "件数"], ["sum", "合計"], ["avg", "平均"], ["min", "最小"], ["max", "最大"]];

function ChartEditor({ step, columns, onChange }: { step: ContourChartStep; columns: string[]; onChange: (s: ContourStep) => void }) {
  const isScatter = step.viz === "scatter";
  const isKpi = step.viz === "kpi";
  const isStacked = step.viz === "stacked";
  const needsGroupBy = !isScatter && !isKpi;
  const needsFn = !isScatter;
  const needsValueCol = needsFn && step.fn !== "count";

  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
        <Input value={step.title ?? ""} onChange={(e) => onChange({ ...step, title: e.target.value })} placeholder="グラフタイトル（任意）" />
        <VizPicker value={step.viz} onChange={(v) => onChange({ ...step, viz: v })} />
      </div>
      {isScatter ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <div className="text-xs text-muted-foreground mb-1">X軸（数値列）</div>
            <StyledSelect value={step.xColumn ?? ""} onChange={(v) => onChange({ ...step, xColumn: v || undefined })} options={colOpts(columns)} />
          </div>
          <div>
            <div className="text-xs text-muted-foreground mb-1">Y軸（数値列）</div>
            <StyledSelect value={step.yColumn ?? ""} onChange={(v) => onChange({ ...step, yColumn: v || undefined })} options={colOpts(columns)} />
          </div>
        </div>
      ) : (
        <div className={`grid gap-2 sm:grid-cols-${isStacked ? "4" : needsValueCol ? "3" : "2"}`}>
          {needsGroupBy && (
            <div>
              <div className="text-xs text-muted-foreground mb-1">カテゴリ軸</div>
              <StyledSelect value={step.groupBy ?? ""} onChange={(v) => onChange({ ...step, groupBy: v || undefined })} options={colOpts(columns)} />
            </div>
          )}
          {needsFn && (
            <div>
              <div className="text-xs text-muted-foreground mb-1">集計関数</div>
              <StyledSelect value={step.fn} onChange={(v) => onChange({ ...step, fn: v as "count" | "sum" | "avg" | "min" | "max" })} options={FN_OPTS} />
            </div>
          )}
          {needsValueCol && (
            <div>
              <div className="text-xs text-muted-foreground mb-1">集計対象列</div>
              <StyledSelect value={step.column ?? ""} onChange={(v) => onChange({ ...step, column: v || undefined })} options={colOpts(columns)} />
            </div>
          )}
          {isStacked && (
            <div>
              <div className="text-xs text-muted-foreground mb-1">系列（色分け）</div>
              <StyledSelect value={step.colorBy ?? ""} onChange={(v) => onChange({ ...step, colorBy: v || undefined })} options={colOpts(columns)} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- 表示部品 ---------- */

function PreviewTable({ columns, rows }: { columns: Col[]; rows: Record<string, unknown>[] }) {
  if (rows.length === 0) return <p className="text-xs text-muted-foreground">該当データがありません。</p>;
  return (
    <div className="overflow-auto rounded-md border max-h-72">
      <table className="w-full text-xs">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            {columns.map((c) => (
              <th key={c.name} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
                {c.name}
                <span className="ml-1 text-muted-foreground">{c.type}</span>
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

type ChartData =
  | { kind: "kv"; data: { key: string; value: number }[] }
  | { kind: "scatter"; data: { x: number; y: number }[] }
  | { kind: "stacked"; data: { key: string; series: string; value: number }[]; seriesKeys: string[] };

function ChartView({ data: cd, viz }: { data: ChartData; viz: ChartViz }) {
  if (cd.kind === "scatter") return <ScatterChart data={cd.data} />;
  if (cd.kind === "stacked") return <StackedChart data={cd.data} seriesKeys={cd.seriesKeys} />;
  return <KvChartView data={cd.data} viz={viz} />;
}

/* ---------- 汎用小物 ---------- */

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
