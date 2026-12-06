import { getConnection } from "@/lib/ontology/store";
import { jsonSafeRows, type DatasetColumn } from "@/lib/datasets/store";
import type { ContourStep } from "@/lib/ontology/schema";
import {
  resolveDataset,
  applySelect,
  applyJoin,
  applyCast,
  applyAggregate,
  applyUnion,
  applyColumnSelect,
  applyRename,
  applySort,
  applyDeduplicate,
  applyLimit,
  applyFillNull,
  applyCompute,
  applyText,
  applyMath,
  applyDateExtract,
  qid,
  type Resolved,
} from "@/lib/datasets/sql-ops";

/**
 * 汎用コンター（分析パス）エンジン（server専用・純関数寄り）。
 * データ加工はパイプラインと同一仕様（TransformStep）を再利用し、chart のみ表示専用（表を変えない）。
 */

export type ContourPath = { source: string; steps: ContourStep[] };

/** 起点データセットに、先頭から upto 個のステップを線形適用した表を合成する。 */
export async function composeContour(
  path: ContourPath,
  upto: number = path.steps.length,
): Promise<Resolved> {
  let cur = await resolveDataset(path.source);
  const n = Math.min(upto, path.steps.length);
  for (let i = 0; i < n; i++) {
    const s = path.steps[i];
    if ("board" in s) continue; // chart: 表示専用。表の状態は変えない。
    if (s.op === "filter") {
      cur = applySelect(cur, {
        columns: cur.columns.map((c) => ({ source: c.name, name: c.name })),
        where: s.where,
        match: s.match,
      });
    } else if (s.op === "cast") {
      cur = applyCast(cur, { casts: s.casts });
    } else if (s.op === "aggregate") {
      cur = applyAggregate(cur, { groupBy: s.groupBy, aggregations: s.aggregations });
    } else if (s.op === "join") {
      cur = applyJoin(cur, await resolveDataset(s.dataset), { kind: s.kind, on: s.on });
    } else if (s.op === "union") {
      cur = applyUnion([cur, await resolveDataset(s.dataset)]);
    } else if (s.op === "select") {
      cur = applyColumnSelect(cur, s.columns);
    } else if (s.op === "rename") {
      cur = applyRename(cur, s.renames);
    } else if (s.op === "sort") {
      cur = applySort(cur, s.by);
    } else if (s.op === "deduplicate") {
      cur = applyDeduplicate(cur, s.columns);
    } else if (s.op === "limit") {
      cur = applyLimit(cur, s.count);
    } else if (s.op === "fillNull") {
      cur = applyFillNull(cur, s.fills);
    } else if (s.op === "compute") {
      cur = applyCompute(cur, s.name, s.formula);
    } else if (s.op === "text") {
      cur = applyText(cur, s.fn, s.column, s.output, s.arg1, s.arg2);
    } else if (s.op === "math") {
      cur = applyMath(cur, s.fn, s.column, s.output, s.precision);
    } else if (s.op === "dateExtract") {
      cur = applyDateExtract(cur, s.fn, s.column, s.output);
    }
  }
  return cur;
}

async function runRows(sql: string, limit: number): Promise<Record<string, unknown>[]> {
  const c = await getConnection();
  const r = await c.run(`select * from (${sql}) limit ${Number(limit)}`);
  return jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
}

async function countRows(sql: string): Promise<number> {
  const c = await getConnection();
  const r = await c.run(`select count(*)::int as n from (${sql})`);
  const rows = (await r.getRowObjects()) as { n: number }[];
  return Number(rows[0]?.n ?? 0);
}

export type ContourPreview = {
  columns: DatasetColumn[];
  rows: Record<string, unknown>[];
  rowCount: number;
  colCount: number;
};

/** 指定ボードまで適用した結果をプレビュー（「データを表示する / 行数と列数を計算」）。 */
export async function previewContour(
  path: ContourPath,
  upto: number,
  limit = 50,
): Promise<ContourPreview> {
  const { sql, columns } = await composeContour(path, upto);
  const [rows, rowCount] = await Promise.all([runRows(sql, limit), countRows(sql)]);
  return { columns, rows, rowCount, colCount: columns.length };
}

/**
 * 図の軸・系列に使う列名を、SQL に埋める前に実在確認してから引用する。
 *
 * 表の加工（sql-ops）は列名を必ず実在確認＋`qid()` で通しているのに、
 * **図を描く問い合わせだけが素の文字列連結だった**。列名に `"` を混ぜれば
 * 任意の SQL が実行でき、`read_text('/etc/passwd')` でホストのファイルや
 * 他の作業空間の DB が読めた。図も表と同じ作法に揃える。
 */
function col(base: Resolved, name: string): string {
  if (!base.columns.some((c) => c.name === name)) throw new Error(`列「${name}」が入力に無い`);
  return qid(name);
}

export type ContourChartData =
  | { kind: "kv"; data: { key: string; value: number }[] }
  | { kind: "scatter"; data: { x: number; y: number }[] }
  | { kind: "stacked"; data: { key: string; series: string; value: number }[]; seriesKeys: string[] };

/** chart ボードの描画データ。viz に応じたデータ形状を返す。 */
export async function contourChart(
  path: ContourPath,
  stepIndex: number,
): Promise<ContourChartData> {
  const step = path.steps[stepIndex];
  if (!step || !("board" in step) || step.board !== "chart") throw new Error("chart ボードではありません");
  const base = await composeContour(path, stepIndex);
  const c = await getConnection();

  // scatter: x/y 列の生データを返す
  if (step.viz === "scatter") {
    const xc = step.xColumn ?? "";
    const yc = step.yColumn ?? "";
    if (!xc || !yc) throw new Error("散布図には X/Y 列が必要です");
    const qx = col(base, xc), qy = col(base, yc);
    const r = await c.run(`select ${qx}::double as x, ${qy}::double as y from (${base.sql}) where ${qx} is not null and ${qy} is not null limit 500`);
    const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
    return { kind: "scatter", data: rows.map((r) => ({ x: Number(r.x ?? 0), y: Number(r.y ?? 0) })) };
  }

  // kpi: 全行を1つの集計値にまとめる
  if (step.viz === "kpi") {
    const fnNeedsCol = step.fn !== "count";
    const target = fnNeedsCol && step.column ? col(base, step.column) : "*";
    const r = await c.run(`select ${step.fn}(${target})::double as value from (${base.sql})`);
    const rows = (await r.getRowObjects()) as { value: number }[];
    const label = step.title || `${step.fn}`;
    return { kind: "kv", data: [{ key: label, value: Number(rows[0]?.value ?? 0) }] };
  }

  // stacked: groupBy × colorBy の2軸で集計
  if (step.viz === "stacked" && step.colorBy && step.groupBy) {
    const fnNeedsCol = step.fn !== "count";
    const aggExpr = fnNeedsCol && step.column ? `${step.fn}(${col(base, step.column)})` : `${step.fn}(*)`;
    const r = await c.run(
      `select ${col(base, step.groupBy)} as k, ${col(base, step.colorBy)} as s, ${aggExpr}::double as value ` +
      `from (${base.sql}) group by 1, 2 order by 1, 2 limit 200`,
    );
    const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
    const seriesKeys = [...new Set(rows.map((r) => String(r.s ?? "")))];
    return {
      kind: "stacked",
      data: rows.map((r) => ({ key: String(r.k ?? ""), series: String(r.s ?? ""), value: Number(r.value ?? 0) })),
      seriesKeys,
    };
  }

  // 通常の kv 集計（bar, column, pie, donut, line, area, treemap, funnel）
  const groupCol = step.groupBy || base.columns[0]?.name || "1";
  const fnNeedsCol = step.fn !== "count";
  const agg = applyAggregate(base, {
    groupBy: [groupCol],
    aggregations: [
      { fn: step.fn, column: fnNeedsCol ? step.column : undefined, name: "value" },
    ],
  });
  const orderDir = (step.viz === "line" || step.viz === "area") ? "1 asc" : "2 desc nulls last";
  const r = await c.run(`select * from (${agg.sql}) order by ${orderDir} limit 30`);
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return { kind: "kv", data: rows.map((x) => ({ key: String(x[groupCol] ?? ""), value: Number(x.value ?? 0) })) };
}
