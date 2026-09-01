import { getConnection } from "@/lib/ontology/store";
import {
  createDatasetFromQuery,
  jsonSafeRows,
  type DatasetColumn,
  type DatasetMeta,
} from "@/lib/datasets/store";
import { writePipelineDef } from "@/lib/defs/loader";
import { generateId } from "@/lib/utils";
import type { PipelineGraph } from "@/lib/ontology/schema";
import {
  resolveDataset,
  applySelect,
  applyCast,
  applyAggregate,
  applyJoin,
  applyUnion,
  type Resolved,
} from "@/lib/datasets/sql-ops";

/**
 * ノードグラフ・パイプラインの合成エンジン（server専用）。
 * 各ノードを SQL サブクエリとして再帰合成する（sql-ops のオペを共有）。
 * ノードの入力は接続(edges)で決まる。join は handle(left/right)で入力を区別する。
 */

/** グラフが参照する入力データセットID（source ノード）。再計算の依存解決に使う。 */
export function referencedDatasetsOfGraph(g: PipelineGraph): string[] {
  const ids = g.nodes.flatMap((n) => (n.op.op === "source" ? [n.op.dataset] : []));
  return [...new Set(ids)];
}

/** 指定ノードの出力を SQL＋列として合成する（再帰・メモ化・循環検出）。 */
export async function composeGraph(
  g: PipelineGraph,
  nodeId: string,
  cache: Map<string, Resolved> = new Map(),
  guard: Set<string> = new Set(),
): Promise<Resolved> {
  const cached = cache.get(nodeId);
  if (cached) return cached;
  if (guard.has(nodeId)) throw new Error("パイプラインが循環しています");
  guard.add(nodeId);

  const node = g.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error("ノードが見つかりません");
  const op = node.op;

  const inEdges = g.edges.filter((e) => e.to === nodeId);
  const inputByHandle = async (handle?: "left" | "right"): Promise<Resolved> => {
    const e = handle
      ? (inEdges.find((x) => x.handle === handle) ?? inEdges.find((x) => !x.handle))
      : inEdges[0];
    if (!e) throw new Error("入力が接続されていません");
    return composeGraph(g, e.from, cache, guard);
  };

  let out: Resolved;
  if (op.op === "source") {
    out = await resolveDataset(op.dataset);
  } else if (op.op === "select") {
    out = applySelect(await inputByHandle(), { columns: op.columns, where: op.where, match: op.match });
  } else if (op.op === "cast") {
    out = applyCast(await inputByHandle(), { casts: op.casts });
  } else if (op.op === "aggregate") {
    out = applyAggregate(await inputByHandle(), {
      groupBy: op.groupBy,
      aggregations: op.aggregations,
    });
  } else if (op.op === "join") {
    out = applyJoin(await inputByHandle("left"), await inputByHandle("right"), {
      kind: op.kind,
      on: op.on,
    });
  } else {
    // union
    const rs = await Promise.all(inEdges.map((e) => composeGraph(g, e.from, cache, guard)));
    if (rs.length < 2) throw new Error("ユニオンには2つ以上の入力が必要です");
    out = applyUnion(rs);
  }

  guard.delete(nodeId);
  cache.set(nodeId, out);
  return out;
}

/** 指定ノードの結果をプレビュー（先頭 limit 行）。 */
export async function previewGraphNode(
  g: PipelineGraph,
  nodeId: string,
  limit = 50,
): Promise<{ columns: DatasetColumn[]; rows: Record<string, unknown>[] }> {
  const { sql, columns } = await composeGraph(g, nodeId);
  const c = await getConnection();
  const r = await c.run(`select * from (${sql}) limit ${Number(limit)}`);
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return { columns, rows };
}

/**
 * グラフの出力ノードを新しいデータセットとして物理化し、グラフ定義を
 * defs/pipelines/<id>.json（Gitの真実）に保存する。以後は元データ更新で再計算される。
 */
export async function saveGraph(g: PipelineGraph, name: string): Promise<DatasetMeta> {
  const { sql, columns } = await composeGraph(g, g.outputNode);
  const pipelineId = generateId("pl_");
  const meta = await createDatasetFromQuery({ name, columns, sql, pipelineId });
  await writePipelineDef({
    kind: "graph",
    id: pipelineId,
    label: name,
    graph: g,
    output: { dataset: meta.id },
  });
  return meta;
}
