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

export type ContourAnalysis = { paths: ContourPathDef[] };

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
    if ("board" in s) continue;
    cur = await applyStep(cur, s);
  }

  guard.delete(pathId);
  if (whole) cache.set(pathId, cur);
  return cur;
}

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

function col(base: Resolved, name: string): string {
  if (!base.columns.some((c) => c.name === name)) throw new Error(`列「${name}」が入力に無い`);
  return qid(name);
}

export type ContourChartData =
  | { kind: "kv"; data: { key: string; value: number }[] }
  | { kind: "scatter"; data: { x: number; y: number }[] }
  | { kind: "stacked"; data: { key: string; series: string; value: number }[]; seriesKeys: string[] };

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

  if (step.viz === "scatter") {
    const xc = step.xColumn ?? "";
    const yc = step.yColumn ?? "";
    if (!xc || !yc) throw new Error("散布図には X/Y 列が必要です");
    const qx = col(base, xc), qy = col(base, yc);
    const r = await c.run(`select ${qx}::double as x, ${qy}::double as y from (${base.sql}) where ${qx} is not null and ${qy} is not null limit 500`);
    const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
    return { kind: "scatter", data: rows.map((r) => ({ x: Number(r.x ?? 0), y: Number(r.y ?? 0) })) };
  }

  if (step.viz === "kpi") {
    const fnNeedsCol = step.fn !== "count";
    const target = fnNeedsCol && step.column ? col(base, step.column) : "*";
    const r = await c.run(`select ${step.fn}(${target})::double as value from (${base.sql})`);
    const rows = (await r.getRowObjects()) as { value: number }[];
    const label = step.title || `${step.fn}`;
    return { kind: "kv", data: [{ key: label, value: Number(rows[0]?.value ?? 0) }] };
  }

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
