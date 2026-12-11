import { getConnection } from "@/lib/ontology/store";
import { generateId } from "@/lib/utils";
import {
  createDatasetFromQuery,
  rebuildDataset,
  listDatasets,
  jsonSafeRows,
  type DatasetColumn,
  type DatasetMeta,
} from "@/lib/datasets/store";
import { type TransformSpec, type PipelineDef } from "@/lib/ontology/schema";
import { pipelineLogicHash } from "@/lib/datasets/logic-hash";
import { loadRegistry, writePipelineDef } from "@/lib/defs/loader";
import { runObjectify } from "@/lib/pipeline/objectify";
import {
  applyAggregate,
  applyCast,
  applyJoin,
  applySelect,
  applyUnion,
  resolveDataset,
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



/** 派生パイプライン（transform / graph）が参照する入力データセットID。 */
function depsOfPipe(p: PipelineDef): string[] {
  if (p.kind === "transform") return referencedIds(p.spec);
  if (p.kind === "graph") return referencedDatasetsOfGraph(p.graph);
  return [];
}

/** 派生データセットを定義から再構築し、行数を返す。 */
async function rebuildOutput(p: PipelineDef, dsId: string): Promise<number> {
  // 作り直した定義の指紋を一緒に控える。あとで定義だけ直されたことに気づける。
  const logicHash = pipelineLogicHash(p);
  if (p.kind === "transform") {
    const { sql, columns } = await buildQuery(p.spec);
    return rebuildDataset(dsId, { sql, columns, logicHash });
  }
  if (p.kind === "graph") {
    const { sql, columns } = await composeGraph(p.graph, p.graph.outputNode);
    return rebuildDataset(dsId, { sql, columns, logicHash });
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
    if (p.kind === "transform" || p.kind === "graph")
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
