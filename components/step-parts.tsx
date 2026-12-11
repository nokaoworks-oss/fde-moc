"use client";

import { useMemo, useState } from "react";
import {
  Filter,
  Type as TypeIcon,
  Sigma,
  GitMerge,
  Rows3,
  Plus,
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
import { TOOL_BTN, TOOL_BTN_LABEL } from "@/components/graph-parts";
import { Input } from "@/components/ui/input";
import { ComputeEditor, COMPARE_OPS } from "@/components/formula-editor";
import { StyledSelect } from "@/components/ui/styled-select";
import type { AttributeType, TransformStep, UnaryStep, TextFn, MathFn, DatePartFn } from "@/lib/ontology/schema";

/**
 * 加工ステップのエディタ（画面横断の共通部品）。
 *
 * パイプライン（/pipelines）と分析ボード（/analysis）は同じ加工仕様
 * （TransformStep）を編集する。かつて 15 種類のエディタと STEP_META が
 * 両方の画面に丸ごと複製されていて、片方だけ直した差が静かに残っていた。
 * **ここが唯一の持ち場**。画面固有の体裁（カードの枠・プレビューの出し方）だけを
 * 各画面に残す。
 */

export type Column = { name: string; type: AttributeType };
export type DsMeta = { id: string; name: string; columns: Column[]; rowCount: number; folder?: string };
export type Step = TransformStep;
export type StepOp = Step["op"];
/** 1 入力の加工の op だけ。グラフのノードが持てるのはこれ。 */
export type UnaryOp = UnaryStep["op"];

export const ATTR_TYPES = ["string", "number", "date", "boolean", "enum"];
export const TYPE_LABEL: Record<string, string> = {
  string: "文字列", number: "数値",
  date: "日付", boolean: "真偽", enum: "選択肢",
};

/** 1 入力の加工（グラフではノードの中身になる）。結合・ユニオンは 2 入力なので含めない。 */
export const UNARY_OPS: readonly UnaryOp[] = [
  "filter", "sort", "deduplicate", "limit",
  "select", "rename", "cast", "fillNull", "compute",
  "text", "math", "dateExtract", "aggregate",
];

/** 追加したばかりの空のステップ。両方の画面が同じ初期値から始まるようにする。 */
export function blankStep<K extends StepOp>(op: K): Extract<Step, { op: K }> {
  // 呼ぶたびに作り直す（モジュール側に 1 つ持つと、ノード間で同じ配列を共有してしまう）
  const blank: { [P in StepOp]: Extract<Step, { op: P }> } = {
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
  return blank[op];
}

export const STEP_CATEGORIES = ["行操作", "列操作", "関数", "結合・集計"] as const;
const STEP_ORDER: Step["op"][] = [
  "filter", "sort", "deduplicate", "limit",
  "select", "rename", "cast", "fillNull", "compute",
  "text", "math", "dateExtract",
  "aggregate", "join", "union",
];

/**
 * 加工の選択（カテゴリ分け＋検索）。
 * ops で出せる種類を絞る ―― グラフでは結合・ユニオンがノードなので、ここには出さない。
 */
export function StepPicker<O extends StepOp>({
  onAdd,
  ops = STEP_ORDER as readonly StepOp[] as readonly O[],
  label = "加工を追加",
  tool = false,
}: {
  onAdd: (op: O) => void;
  ops?: readonly O[];
  label?: string;
  /** 道具箱の中に置くとき（アイコンの下に小さな文字）。既定は普通のボタン。 */
  tool?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const filtered = useMemo(() => {
    if (!q.trim()) return ops;
    const lc = q.toLowerCase();
    return ops.filter((op) => {
      const m = STEP_META[op];
      return m.label.toLowerCase().includes(lc)
        || m.category.toLowerCase().includes(lc)
        || m.keywords.toLowerCase().includes(lc);
    });
  }, [q, ops]);

  const grouped = useMemo(() => {
    const map = new Map<string, O[]>();
    for (const cat of STEP_CATEGORIES) map.set(cat, []);
    for (const op of filtered) {
      const cat = STEP_META[op].category;
      map.get(cat)?.push(op);
    }
    return [...map.entries()].filter(([, ops]) => ops.length > 0);
  }, [filtered]);

  return (
    <div className="relative">
      {tool ? (
        <button className={TOOL_BTN} onClick={() => { setOpen((v) => !v); setQ(""); }}>
          <Plus className="size-4" />
          <span className={TOOL_BTN_LABEL}>{label}</span>
        </button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => { setOpen((v) => !v); setQ(""); }}>
          <Plus className="size-4" /> {label}
        </Button>
      )}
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

export const STEP_META: Record<Step["op"], { icon: typeof Filter; label: string; category: string; keywords: string }> = {
  filter: { icon: Filter, label: "絞込（フィルタ）", category: "行操作", keywords: "filter where 条件 抽出" },
  sort: { icon: ArrowUpDown, label: "ソート", category: "行操作", keywords: "sort order 並び替え 順" },
  deduplicate: { icon: CopyMinus, label: "重複除去", category: "行操作", keywords: "distinct unique 一意 重複" },
  limit: { icon: Hash, label: "行数制限", category: "行操作", keywords: "limit top head 先頭" },
  select: { icon: Columns3, label: "列の選択・並替", category: "列操作", keywords: "select column pick 選択 並替 削除" },
  rename: { icon: PenLine, label: "列名変更", category: "列操作", keywords: "rename alias 名前 変更" },
  cast: { icon: TypeIcon, label: "型変換", category: "列操作", keywords: "cast convert type 変換 文字列 数値 日付" },
  fillNull: { icon: ShieldOff, label: "NULL埋め", category: "列操作", keywords: "coalesce null default 空 欠損 補完" },
  compute: { icon: Braces, label: "計算列を作る", category: "列操作", keywords: "expression formula 式 計算 追加 場合分け" },
  text: { icon: CaseSensitive, label: "テキスト関数", category: "関数", keywords: "trim upper lower replace substring concat 文字列 テキスト pad 0埋め ゼロ埋め 桁合わせ 桁揃え" },
  math: { icon: Calculator, label: "数値関数", category: "関数", keywords: "round abs ceil floor 四捨五入 絶対値 切上 切捨" },
  dateExtract: { icon: Calendar, label: "日付部分の抽出", category: "関数", keywords: "year month day 年 月 日 曜日" },
  aggregate: { icon: Sigma, label: "集計", category: "結合・集計", keywords: "group sum avg count min max 合計 平均 件数" },
  join: { icon: GitMerge, label: "結合（JOIN）", category: "結合・集計", keywords: "join merge left inner 結合 マージ" },
  union: { icon: Rows3, label: "ユニオン", category: "結合・集計", keywords: "union append 縦積み 結合" },
};


/**
 * ステップ 1 つのエディタ（種類ごとの振り分け）。
 * カードの枠やプレビューの出し方は画面側の仕事なので、ここは中身だけを描く。
 */
export function StepEditor({
  step, columns, datasets, dsById, onChange,
}: {
  step: Step;
  columns: string[];
  datasets: DsMeta[];
  dsById: Map<string, DsMeta>;
  onChange: (next: Step) => void;
}) {
  return (
    <>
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
    </>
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
  ["padStart", "padStart(桁数, 埋め文字) — 先頭を0埋め"],
  ["padEnd", "padEnd(桁数, 埋め文字) — 末尾を0埋め"],
];

function TextEditor({ step, columns, onChange }: { step: Extract<Step, { op: "text" }>; columns: string[]; onChange: (s: Step) => void }) {
  const needsArg1 = ["left", "right", "substring", "replace", "concat", "padStart", "padEnd"].includes(step.fn);
  const needsArg2 = ["substring", "replace", "padStart", "padEnd"].includes(step.fn);
  const arg1Label: Record<string, string> = { left: "文字数", right: "文字数", substring: "開始位置", replace: "検索文字列", concat: "結合する文字列", padStart: "桁数", padEnd: "桁数" };
  const arg2Label: Record<string, string> = { substring: "長さ", replace: "置換文字列", padStart: "埋め文字（既定 0）", padEnd: "埋め文字（既定 0）" };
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

export function PreviewTable({
  columns, rows, max = "max-h-56",
}: {
  columns: Column[];
  rows: Record<string, unknown>[];
  /** 側パネルと全面のボードでは入る高さが違う。 */
  max?: string;
}) {
  if (rows.length === 0) return <p className="text-xs text-muted-foreground">該当データがありません。</p>;
  return (
    <div className={"overflow-auto rounded-md border " + max}>
      <table className="w-full text-xs">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            {columns.map((c) => (
              <th key={c.name} className="px-2 py-1 text-left font-medium whitespace-nowrap align-bottom">
                <div>{c.name}</div>
                {/* 型は名前の下（Foundry の表と同じ。横に並べると名前が読みにくい） */}
                <div className="text-[10px] font-normal text-muted-foreground">
                  {TYPE_LABEL[c.type]}
                </div>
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

export function colOpts(columns: string[]): [string, string][] {
  return [["", "（列を選択）"], ...columns.map((c) => [c, c] as [string, string])];
}

export function MiniAdd({ onClick, label }: { onClick: () => void; label: string }) {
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
