import { getConnection } from "@/lib/ontology/store";
import { jsonSafeRows, type DatasetColumn } from "@/lib/datasets/store";
import type { ContourPathDef } from "@/lib/ontology/schema";
import {
  applyAggregate,
  applyStep,
  qid,
  resolveDataset,
  type Resolved,
} from "@/lib/datasets/sql-ops";

/**
 * 汎用分析ボード（分析パス）エンジン（server専用・純関数寄り）。
 * データ加工はパイプラインと同一仕様（TransformStep）を再利用し、chart のみ表示専用（表を変えない）。
 */

export type ContourAnalysis = { paths: ContourPathDef[] };

/**
 * 1 本のパスの結果を合成する。
 *
 * 起点が別のパスなら、そのパスを**丸ごと**合成してから自分のボードを積む
 * （パイプラインのノードグラフと同じ再帰・メモ化・循環検出）。
 * メモ化するのは最後まで積んだ結果だけ ―― upto で途中まで止めた結果を
 * ためると、同じパスを下流が参照したときに短い方が使われる。
 */
export async function composeContourPath(
  a: ContourAnalysis,
  pathId: string,
  upto?: number,
  cache: Map<string, Resolved> = new Map(),
  guard: Set<string> = new Set(),
): Promise<Resolved> {
  const path = a.paths.find((p) => p.id === pathId);
  if (!path) throw new Error("パスが見つかりません");

  const whole = upto === undefined || upto >= path.steps.length;
  if (whole) {
    const hit = cache.get(pathId);
    if (hit) return hit;
  }
  if (guard.has(pathId)) throw new Error("パスの起点が循環しています");
  guard.add(pathId);

  let cur =
    path.from.kind === "dataset"
      ? await resolveDataset(path.from.dataset)
      : await composeContourPath(a, path.from.path, undefined, cache, guard);

  const n = Math.min(upto ?? path.steps.length, path.steps.length);
  for (let i = 0; i < n; i++) {
    const s = path.steps[i];
    if ("board" in s) continue; // chart: 表示専用。表の状態は変えない。
    // 加工はパイプラインと同一仕様。分岐は sql-ops の applyStep が唯一の持ち場。
    cur = await applyStep(cur, s);
  }

  guard.delete(pathId);
  if (whole) cache.set(pathId, cur);
  return cur;
}

/**
 * 各ボードの「入力に当たる列」を先頭から順に返す（最後の要素はパス全体の出力）。
 *
 * **問い合わせは 1 本も投げない。** 列は SQL の組み立て（sql-ops）だけで決まるので、
 * 全段ぶんまとめて取っても費用はゼロ。画面が列を自分で溜め込むと、5 枚目の
 * ボードで増えた列が 1 枚目の選択肢に現れて、保存して初めて「その列は無い」と
 * 分かることになる。
 */
export async function contourColumns(
  a: ContourAnalysis,
  pathId: string,
): Promise<string[][]> {
  const path = a.paths.find((p) => p.id === pathId);
  if (!path) throw new Error("パスが見つかりません");

  let cur =
    path.from.kind === "dataset"
      ? await resolveDataset(path.from.dataset)
      : await composeContourPath(a, path.from.path);

  const out: string[][] = [cur.columns.map((c) => c.name)];
  for (const s of path.steps) {
    if (!("board" in s)) cur = await applyStep(cur, s);
    out.push(cur.columns.map((c) => c.name));
  }
  return out;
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
  a: ContourAnalysis,
  pathId: string,
  upto: number,
  limit = 50,
): Promise<ContourPreview> {
  const { sql, columns } = await composeContourPath(a, pathId, upto);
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
  a: ContourAnalysis,
  pathId: string,
  stepIndex: number,
): Promise<ContourChartData> {
  const path = a.paths.find((p) => p.id === pathId);
  const step = path?.steps[stepIndex];
  if (!step || !("board" in step) || step.board !== "chart") throw new Error("chart ボードではありません");
  const base = await composeContourPath(a, pathId, stepIndex);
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
