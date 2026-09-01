import { getConnection } from "@/lib/ontology/store";
import { generateId } from "@/lib/utils";
import {
  createDatasetFromQuery,
  rebuildDataset,
  renameDataset,
  getDatasetMeta,
  listDatasets,
  jsonSafeRows,
  type DatasetColumn,
  type DatasetMeta,
} from "@/lib/datasets/store";
import { type TransformSpec, type PipelineDef, type TransformStep } from "@/lib/ontology/schema";
import { loadRegistry, writePipelineDef } from "@/lib/defs/loader";
import { runObjectify } from "@/lib/pipeline/objectify";
import {
  resolveDataset,
  applySelect,
  applyCast,
  applyAggregate,
  applyJoin,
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
  type Resolved,
} from "@/lib/datasets/sql-ops";
import {
  composeGraph,
  referencedDatasetsOfGraph,
} from "@/lib/datasets/pipeline-graph";

/**
 * 単発の宣言的変換（データセットID指定）。SQL 合成の実体は lib/datasets/sql-ops.ts が持ち、
 * ここは spec の source をデータセットとして解決してオペに渡す薄い層。
 * spec は defs/pipelines/*.json に永続化（Gitの唯一の真実）。ノードグラフ版は pipeline-graph.ts。
 */

export { transformSpec, type TransformSpec } from "@/lib/ontology/schema";

/** スペックが参照するデータセットID（再計算の依存解決に使う）。 */
export function referencedIds(spec: TransformSpec): string[] {
  switch (spec.op) {
    case "select":
    case "aggregate":
    case "cast":
      return [spec.source];
    case "join":
      return [spec.left, spec.right];
    case "union":
      return spec.sources;
  }
}

/** スペックから SQL と結果列（名前＋型）を構築する。 */
export async function buildQuery(spec: TransformSpec): Promise<Resolved> {
  switch (spec.op) {
    case "select":
      return applySelect(await resolveDataset(spec.source), {
        columns: spec.columns,
        where: spec.where,
        match: spec.match,
      });
    case "cast":
      return applyCast(await resolveDataset(spec.source), { casts: spec.casts });
    case "aggregate":
      return applyAggregate(await resolveDataset(spec.source), {
        groupBy: spec.groupBy,
        aggregations: spec.aggregations,
      });
    case "join":
      return applyJoin(
        await resolveDataset(spec.left),
        await resolveDataset(spec.right),
        { kind: spec.kind, on: spec.on },
      );
    case "union":
      return applyUnion(await Promise.all(spec.sources.map(resolveDataset)));
  }
}

/** 変換結果をプレビュー（先頭 limit 行）。保存せず確認するため。 */
export async function previewTransform(
  spec: TransformSpec,
  limit = 50,
): Promise<{ columns: DatasetColumn[]; rows: Record<string, unknown>[] }> {
  const { sql, columns } = await buildQuery(spec);
  const c = await getConnection();
  const r = await c.run(`select * from (${sql}) limit ${Number(limit)}`);
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return { columns, rows };
}

/**
 * 変換結果を新しいデータセットとして保存（物理化）し、パイプライン定義を
 * defs/pipelines/<id>.json に書く（Gitの唯一の真実）。データセットは定義をIDで参照する。
 */
export async function saveTransform(
  spec: TransformSpec,
  name: string,
): Promise<DatasetMeta> {
  const { sql, columns } = await buildQuery(spec);
  const pipelineId = generateId("pl_");
  const meta = await createDatasetFromQuery({ name, columns, sql, pipelineId });
  await writePipelineDef({
    kind: "transform",
    id: pipelineId,
    label: name,
    spec,
    output: { dataset: meta.id },
  });
  return meta;
}

/**
 * 線形の加工ステップ列を sql-ops で合成する（起点データセット→絞込/型変換/集計/結合を順に適用）。
 * upto を指定すると先頭 upto ステップまで（ステップ単位のプレビュー用）。
 */
export async function composeSteps(
  source: string,
  steps: TransformStep[],
  upto: number = steps.length,
): Promise<Resolved> {
  let cur = await resolveDataset(source);
  const n = Math.min(upto, steps.length);
  for (let i = 0; i < n; i++) {
    const s = steps[i];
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

/** ステップ列が参照する入力データセットID（起点＋結合/ユニオン相手）。 */
function referencedIdsOfSteps(source: string, steps: TransformStep[]): string[] {
  return [
    source,
    ...steps.flatMap((s) => (s.op === "join" || s.op === "union" ? [s.dataset] : [])),
  ];
}

/** 加工ステップを先頭 upto まで適用した結果をプレビュー（保存しない）。 */
export async function previewSteps(
  source: string,
  steps: TransformStep[],
  upto: number,
  limit = 50,
): Promise<{ columns: DatasetColumn[]; rows: Record<string, unknown>[] }> {
  const { sql, columns } = await composeSteps(source, steps, upto);
  const c = await getConnection();
  const r = await c.run(`select * from (${sql}) limit ${Number(limit)}`);
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return { columns, rows };
}

/**
 * 加工ステップ列を出力データセットとして保存する。
 * editId 指定時は既存パイプラインを更新（同じ出力データセットを再構築＝編集再開）、
 * 未指定なら新規データセットを作成する。いずれも定義（kind=steps）を defs に書く。
 */
export async function saveSteps(
  source: string,
  steps: TransformStep[],
  name: string,
  editId?: string,
): Promise<DatasetMeta> {
  const { sql, columns } = await composeSteps(source, steps);

  if (editId) {
    const reg = await loadRegistry();
    const existing = reg.pipelines.find((p) => p.kind === "steps" && p.id === editId);
    if (!existing || existing.kind !== "steps") throw new Error("編集対象のパイプラインが見つかりません");
    const outId = existing.output.dataset;
    await rebuildDataset(outId, { sql, columns }); // 同じ出力データセットを作り直す
    await renameDataset(outId, name);
    await writePipelineDef({ kind: "steps", id: editId, label: name, source, steps, output: { dataset: outId } });
    const meta = await getDatasetMeta(outId);
    if (!meta) throw new Error("出力データセットが見つかりません");
    return meta;
  }

  const pipelineId = generateId("pl_");
  const meta = await createDatasetFromQuery({ name, columns, sql, pipelineId });
  await writePipelineDef({
    kind: "steps",
    id: pipelineId,
    label: name,
    source,
    steps,
    output: { dataset: meta.id },
  });
  return meta;
}

/** 派生パイプライン（transform / graph / steps）が参照する入力データセットID。 */
function depsOfPipe(p: PipelineDef): string[] {
  if (p.kind === "transform") return referencedIds(p.spec);
  if (p.kind === "graph") return referencedDatasetsOfGraph(p.graph);
  if (p.kind === "steps") return referencedIdsOfSteps(p.source, p.steps);
  return [];
}

/** 派生データセットを定義から再構築し、行数を返す。 */
async function rebuildOutput(p: PipelineDef, dsId: string): Promise<number> {
  if (p.kind === "transform") {
    const { sql, columns } = await buildQuery(p.spec);
    return rebuildDataset(dsId, { sql, columns });
  }
  if (p.kind === "graph") {
    const { sql, columns } = await composeGraph(p.graph, p.graph.outputNode);
    return rebuildDataset(dsId, { sql, columns });
  }
  if (p.kind === "steps") {
    const { sql, columns } = await composeSteps(p.source, p.steps);
    return rebuildDataset(dsId, { sql, columns });
  }
  return 0;
}

/**
 * データセットを再計算し、依存する派生データセット（transform/graph）も順に再計算する。
 * パイプライン定義（defs/pipelines）を唯一の真実として依存グラフを組み、取込元を起点に
 * 推移的な依存先をトポロジカル順で再実行する（＝元データ更新→再計算）。最後にオブジェクト化も再実行。
 */
export type RecomputeStep = {
  id: string;
  name: string;
  rowCount: number;
  ms: number;
  startedAt: string;
};

export async function recomputeDataset(
  id: string,
  onStep?: (step: RecomputeStep) => void,
): Promise<{ id: string; name: string; rowCount: number }[]> {
  const [all, reg] = await Promise.all([listDatasets(), loadRegistry()]);
  const byId = new Map(all.map((d) => [d.id, d]));
  if (!byId.has(id)) throw new Error("データセットが見つかりません");

  // 出力データセットID → 派生パイプライン（依存グラフの辺）
  const pipeByOutput = new Map<string, PipelineDef>();
  for (const p of reg.pipelines)
    if (p.kind === "transform" || p.kind === "graph" || p.kind === "steps")
      pipeByOutput.set(p.output.dataset, p);

  // 再計算対象 S = id ∪ その推移的な依存先
  const inScope = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [outId, p] of pipeByOutput) {
      if (inScope.has(outId)) continue;
      if (depsOfPipe(p).some((r) => inScope.has(r))) {
        inScope.add(outId);
        grew = true;
      }
    }
  }

  // 依存元が先に済むトポロジカル順で再計算（取込元＝定義無しはスキップ）
  const results: { id: string; name: string; rowCount: number }[] = [];
  const done = new Set<string>();
  while (done.size < inScope.size) {
    let progressed = false;
    for (const dsId of inScope) {
      if (done.has(dsId)) continue;
      const pipe = pipeByOutput.get(dsId);
      const deps = pipe ? depsOfPipe(pipe).filter((r) => inScope.has(r)) : [];
      if (!deps.every((r) => done.has(r))) continue;
      if (pipe && byId.has(dsId)) {
        const st = Date.now();
        const rowCount = await rebuildOutput(pipe, dsId);
        const name = byId.get(dsId)?.name ?? dsId;
        results.push({ id: dsId, name, rowCount });
        onStep?.({ id: dsId, name, rowCount, ms: Date.now() - st, startedAt: new Date(st).toISOString() });
      }
      done.add(dsId);
      progressed = true;
    }
    if (!progressed) break; // 循環などの保険
  }

  // 最終段: 再計算スコープ内のデータセットを源泉とするオブジェクト化を再実行
  for (const p of reg.pipelines) {
    if (p.kind !== "objectify" || !inScope.has(p.source)) continue;
    const st = Date.now();
    const r = await runObjectify(p);
    const name = `${p.label}（→${r.target}）`;
    results.push({ id: p.id, name, rowCount: r.count });
    onStep?.({ id: p.id, name, rowCount: r.count, ms: Date.now() - st, startedAt: new Date(st).toISOString() });
  }
  return results;
}
