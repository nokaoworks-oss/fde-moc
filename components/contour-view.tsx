"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Filter,
  BarChart3,
  Table2,
  Play,
  Trash2,
  Save,
  Loader2,
  FolderOpen,
  Plus,
  GitBranch,
  Workflow,
  FilePlus2,
  X,
  ArrowDown,
  Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import type { ContourStep, ContourChartStep, ChartViz, ContourDef, ContourPathDef } from "@/lib/ontology/schema";
import { VIZ_LABEL_MAP, VizPicker } from "@/components/chart-parts";
import { KvChartView, ScatterChart, StackedChart } from "@/components/charts";
import { StyledSelect } from "@/components/ui/styled-select";
import {
  StepPicker,
  StepEditor,
  PreviewTable,
  STEP_META,
  blankStep,
  colOpts,
  type Column,
  type DsMeta,
  type StepOp,
} from "@/components/step-parts";
import { generateId } from "@/lib/utils";
import { IssueButton } from "@/components/issue-button";
import { ExportButtons } from "@/components/export-buttons";

type Col = Column;
type Ds = DsMeta;
type Saved = ContourDef;

function isChart(s: ContourStep): s is ContourChartStep {
  return "board" in s;
}

/** パスの起点を人が読む形にする（データセット名、または上流のパス名）。 */
function originLabel(p: ContourPathDef, paths: ContourPathDef[], dsById: Map<string, Ds>): string {
  const from = p.from;
  if (from.kind === "dataset") return dsById.get(from.dataset)?.name ?? from.dataset;
  const up = paths.find((x) => x.id === from.path);
  return `パス「${up?.label ?? from.path}」の結果`;
}

/** ボードの間に置く流れの印（Foundry はデータが上から下へ流れることを矢印で示す）。 */
function FlowArrow() {
  return (
    <div className="flex justify-center">
      <ArrowDown className="size-3.5 text-muted-foreground/40" />
    </div>
  );
}

/* ---------- メインコンポーネント ---------- */

export function ContourView({ datasets, saved }: { datasets: Ds[]; saved: Saved[] }) {
  const router = useRouter();
  /** 開いている分析の id。あるときの保存は上書き（無いと保存のたびに増える）。 */
  const [defId, setDefId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [paths, setPaths] = useState<ContourPathDef[]>([]);
  const [activeId, setActiveId] = useState("");
  /** ボードごとの入力列。エンジンが返した値だけを使い、画面では作らない。 */
  const [cols, setCols] = useState<string[][]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const dsById = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);
  const active = paths.find((p) => p.id === activeId) ?? null;

  // 列はエンジンから引く。問い合わせは投げないので、直すたびに呼んでよい。
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!activeId || paths.length === 0) {
        if (alive) setCols([]);
        return;
      }
      try {
        const res = await fetch("/api/analysis/columns", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ analysis: { paths }, pathId: activeId }),
        });
        const d = await res.json();
        if (alive) setCols(d.ok ? (d.columns as string[][]) : []);
      } catch {
        if (alive) setCols([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [paths, activeId]);

  const buildBody = useCallback(() => ({ analysis: { paths }, pathId: activeId }), [paths, activeId]);

  function patchActive(fn: (p: ContourPathDef) => ContourPathDef) {
    setPaths((ps) => ps.map((p) => (p.id === activeId ? fn(p) : p)));
  }

  function addBoard(step: ContourStep) {
    patchActive((p) => ({ ...p, steps: [...p.steps, step] }));
  }

  function newPath(from: ContourPathDef["from"], name: string) {
    const id = generateId("cp_", 6);
    setPaths((ps) => [...ps, { id, label: name, from, steps: [] }]);
    setActiveId(id);
    setMsg("");
  }

  function removePath(id: string) {
    // 起点にしているパスがあると、消した瞬間に向こうが開けなくなる。先に断る。
    const children = paths.filter((p) => p.from.kind === "path" && p.from.path === id);
    if (children.length > 0) {
      setMsg(`このパスは「${children.map((c) => c.label).join("、")}」の起点なので消せません。`);
      return;
    }
    const rest = paths.filter((p) => p.id !== id);
    setPaths(rest);
    if (activeId === id) setActiveId(rest[0]?.id ?? "");
    setMsg("");
  }

  function loadSaved(c: Saved) {
    setDefId(c.id);
    setLabel(c.label);
    setPaths(c.paths);
    setActiveId(c.paths[0]?.id ?? "");
    setMsg("");
  }

  function newAnalysis() {
    setDefId(null);
    setLabel("");
    setPaths([]);
    setActiveId("");
    setMsg("");
  }

  async function save() {
    if (!label.trim() || paths.length === 0) {
      setMsg("分析名と、少なくとも 1 本のパスが必要です。");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      const id = defId ?? generateId("ct_");
      const res = await fetch("/api/defs/analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contour: { id, label, paths } }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg(d.error ?? "保存に失敗しました。");
        return;
      }
      setDefId(id);
      setMsg(defId ? "保存済みの分析を上書きしました。" : "分析を定義として保存しました。");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  /**
   * このパスをパイプラインに移す。
   * 探索は分析ボード、固まった手順はパイプライン ―― 分析のままだと
   * 出力データセットが無いので、上流が変わっても誰も作り直さない。
   */
  async function toPipeline() {
    if (!active) return;
    setSaving(true);
    setMsg("");
    try {
      const res = await fetch("/api/analysis/to-pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildBody(), name: `${label || "分析"}／${active.label}` }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg(d.error ?? "パイプラインへの変換に失敗しました。");
        return;
      }
      const dropped = Number(d.charts ?? 0);
      setMsg(
        `パイプラインを作りました（出力: ${d.dataset?.name ?? ""}）。` +
          (dropped > 0 ? `図のボード ${dropped} 枚は表示専用なので移していません。` : ""),
      );
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const dsOptions: [string, string][] = datasets.map((d) => [d.id, d.name]);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">分析ボード</h1>
          <p className="text-sm text-muted-foreground mt-1">
            データセットを起点に、ボードを上から積んで試します。
            枝分かれはパスを分けて行い、固まった手順はパイプラインに移します。
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* 保存前の下書きも書き出せる（画面に出ている表と同じ中身を出す） */}
          {active && <ExportButtons target={{ analysis: { paths }, pathId: active.id }} />}
          <IssueButton target="分析ボード" />
        </div>
      </div>

      {saved.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            <FolderOpen className="size-4" /> 保存済みの分析:
          </span>
          {saved.map((c) => (
            <span
              key={c.id}
              className={`inline-flex items-center rounded-full border text-xs ${c.id === defId ? "border-primary text-primary" : ""}`}
            >
              <button className="pl-3 pr-1 py-1 hover:text-foreground" onClick={() => loadSaved(c)}>
                {c.label}
                <span className="ml-1 text-muted-foreground">{c.paths.length} パス</span>
              </button>
              <button
                className="pr-2 pl-1 py-1 text-muted-foreground hover:text-destructive"
                onClick={async () => {
                  await fetch(`/api/analysis/${c.id}`, { method: "DELETE" });
                  if (defId === c.id) newAnalysis();
                  router.refresh();
                }}
                title="削除"
              >
                <Trash2 className="size-3" />
              </button>
            </span>
          ))}
          <Button variant="ghost" size="sm" onClick={newAnalysis}>
            <FilePlus2 className="size-4" /> 新しい分析
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="py-4 space-y-3">
          <label className="space-y-1 text-sm block sm:max-w-md">
            <span className="text-xs text-muted-foreground">分析名</span>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="災害関連死_能登町_避難者IDを結合" />
          </label>
        </CardContent>
      </Card>

      {/* パスの一覧。分岐はここで行う（1 本のパスは直線のまま） */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        {paths.map((p) => (
          <span
            key={p.id}
            className={`inline-flex items-center rounded-t-md border-b-2 text-sm ${
              p.id === activeId
                ? "border-primary text-foreground bg-accent/40"
                : "border-transparent text-muted-foreground hover:bg-accent/20"
            }`}
          >
            <button className="pl-3 pr-1 py-1.5 hover:text-foreground" onClick={() => setActiveId(p.id)}>
              {p.from.kind === "path" && <GitBranch className="size-3 inline mr-1" />}
              {p.label}
              <span className="ml-1 text-xs text-muted-foreground">{p.steps.length}</span>
            </button>
            <button
              className="pr-2 pl-1 py-1.5 text-muted-foreground hover:text-destructive"
              onClick={() => removePath(p.id)}
              title="パスを削除"
            >
              <Trash2 className="size-3" />
            </button>
          </span>
        ))}
        {/* パスの追加（Foundry はタブの右端の ＋ から新しいパスを作る） */}
        <div className={paths.length === 0 ? "w-72" : "w-48"}>
          <StyledSelect
            value=""
            onChange={(v) => {
              if (!v) return;
              newPath({ kind: "dataset", dataset: v }, dsById.get(v)?.name ?? "新しいパス");
            }}
            options={[["", paths.length === 0 ? "＋ 起点データセットを選ぶ" : "＋ データセットから"], ...dsOptions]}
          />
        </div>
        {active && (
          <button
            onClick={() => newPath({ kind: "path", path: active.id }, `${active.label} から`)}
            title="このパスの結果を起点に、新しいパスを作る"
            className="inline-flex items-center justify-center size-7 rounded border text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
        )}
      </div>

      {!active ? (
        <p className="text-sm text-muted-foreground">起点データセットを選ぶと、ボードを積めます。</p>
      ) : (
        <>
          {/* 起点のカード（Foundry はパスの先頭に出所と件数を出す） */}
          <Card className="overflow-hidden py-0 gap-0">
            <CardContent className="py-3">
              <div className="flex items-center gap-1.5 text-sm">
                {active.from.kind === "dataset" ? (
                  <Database className="size-4 text-muted-foreground" />
                ) : (
                  <GitBranch className="size-4 text-muted-foreground" />
                )}
                <span className="font-medium">{originLabel(active, paths, dsById)}</span>
              </div>
              {active.from.kind === "dataset" && (
                <div className="mt-1 text-xs text-muted-foreground">
                  {dsById.get(active.from.dataset)?.rowCount ?? 0} 行 ·{" "}
                  {dsById.get(active.from.dataset)?.columns.length ?? 0} 列
                </div>
              )}
            </CardContent>
          </Card>

          {active.steps.map((step, i) => (
            <Fragment key={`${active.id}:${i}`}>
              <FlowArrow />
              <BoardCard
                index={i}
                step={step}
                columns={cols[i] ?? []}
                datasets={datasets}
                dsById={dsById}
                onChange={(next) => patchActive((p) => ({ ...p, steps: p.steps.map((s, k) => (k === i ? next : s)) }))}
                onRemove={() => patchActive((p) => ({ ...p, steps: p.steps.filter((_, k) => k !== i) }))}
                buildBody={buildBody}
              />
            </Fragment>
          ))}

          <FlowArrow />

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">ボードを追加:</span>
            <StepPicker onAdd={(op: StepOp) => addBoard(blankStep(op))} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => addBoard({ board: "chart", viz: "bar", groupBy: "", fn: "count" } as ContourChartStep)}
            >
              <BarChart3 className="size-4" /> グラフ化
            </Button>
          </div>

          <Card>
            <CardContent className="py-4 flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">分析</span>
              <span className="text-xs text-muted-foreground">
                {paths.length} パス / このパス {active.steps.length} ボード
              </span>
              <div className="ml-auto flex items-center gap-2">
                {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
                <Button variant="outline" size="sm" onClick={toPipeline} disabled={saving}>
                  <Workflow className="size-4" /> パイプラインに移す
                </Button>
                <Button size="sm" onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                  {defId ? "上書き保存" : "定義として保存"}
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
  index, step, columns, datasets, dsById, onChange, onRemove, buildBody,
}: {
  index: number;
  step: ContourStep;
  columns: string[];
  datasets: Ds[];
  dsById: Map<string, Ds>;
  onChange: (next: ContourStep) => void;
  onRemove: () => void;
  buildBody: () => { analysis: { paths: ContourPathDef[] }; pathId: string };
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
      const res = await fetch("/api/analysis/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildBody(), upto: index + 1 }),
      });
      const data = await res.json();
      if (data.ok) setPreview(data);
      else setError(data.error ?? "プレビューに失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function drawChart() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/analysis/chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildBody(), step: index }),
      });
      const data = await res.json();
      if (data.ok) setChart(data.data as ChartData);
      else setError(data.error ?? "グラフ化に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="overflow-hidden py-0 gap-0">
      {/* 見出しの帯（Foundry のボードは種類を帯に出し、操作は右端に寄せる） */}
      <div className="flex items-center gap-1.5 border-b bg-muted/40 px-3 py-1.5">
        <meta.icon className="size-3.5 text-muted-foreground" />
        <span className="text-[11px] font-medium tracking-wider text-muted-foreground">
          {meta.label}
        </span>
        <span className="text-[10px] text-muted-foreground/60">#{index + 1}</span>
        <button
          className="ml-auto text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          title="このボードを外す"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <CardContent className="py-3 space-y-3">
        {isChart(step) ? (
          <ChartEditor step={step} columns={columns} onChange={onChange} />
        ) : (
          <StepEditor step={step} columns={columns} datasets={datasets} dsById={dsById} onChange={onChange} />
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
        {preview && <PreviewTable columns={preview.columns} rows={preview.rows} max="max-h-72" />}
      </CardContent>
    </Card>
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

type ChartData =
  | { kind: "kv"; data: { key: string; value: number }[] }
  | { kind: "scatter"; data: { x: number; y: number }[] }
  | { kind: "stacked"; data: { key: string; series: string; value: number }[]; seriesKeys: string[] };

function ChartView({ data: cd, viz }: { data: ChartData; viz: ChartViz }) {
  if (cd.kind === "scatter") return <ScatterChart data={cd.data} />;
  if (cd.kind === "stacked") return <StackedChart data={cd.data} seriesKeys={cd.seriesKeys} />;
  return <KvChartView data={cd.data} viz={viz} />;
}

