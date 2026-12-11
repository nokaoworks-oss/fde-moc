import { getConnection } from "@/lib/ontology/store";
import {
  createDatasetFromQuery,
  getDatasetMeta,
  jsonSafeRows,
  rebuildDataset,
  renameDataset,
  type DatasetColumn,
  type DatasetMeta,
} from "@/lib/datasets/store";
import { loadRegistry, writePipelineDef } from "@/lib/defs/loader";
import { generateId } from "@/lib/utils";
import type { PipelineDef, PipelineGraph, TransformStep } from "@/lib/ontology/schema";
import { pipelineLogicHash } from "@/lib/datasets/logic-hash";
import {
  resolveDataset,
  applyUnaryStep,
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
  } else if (op.op === "step") {
    // 加工の種類による分岐は sql-ops の applyUnaryStep が唯一の持ち場
    out = applyUnaryStep(await inputByHandle(), op.step);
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
 * グラフの出力ノードをデータセットとして物理化し、グラフ定義を
 * defs/pipelines/<id>.json（Gitの真実）に保存する。以後は元データ更新で再計算される。
 *
 * editId を渡すと既存のパイプラインを更新する ―― **同じ出力データセットを作り直す**。
 * 新しい入れ物を作ってしまうと、その出力に乗っているダッシュボード・オブジェクト化・
 * 帳票の参照が古い入れ物を向いたまま残り、画面は壊れずに古い数字を出し続ける。
 */
export async function saveGraph(
  g: PipelineGraph,
  name: string,
  editId?: string,
): Promise<DatasetMeta> {
  const { sql, columns } = await composeGraph(g, g.outputNode);

  if (editId) {
    const reg = await loadRegistry();
    const existing = reg.pipelines.find((p) => p.kind === "graph" && p.id === editId);
    if (!existing || existing.kind !== "graph")
      throw new Error("編集対象のパイプラインが見つかりません");
    const outId = existing.output.dataset;
    const def: PipelineDef = { kind: "graph", id: editId, label: name, graph: g, output: existing.output };
    await rebuildDataset(outId, { sql, columns, logicHash: pipelineLogicHash(def) });
    await renameDataset(outId, name);
    await writePipelineDef({
      kind: "graph",
      id: editId,
      label: name,
      graph: g,
      output: existing.output, // materializeInto の宣言を落とさない
    });
    const meta = await getDatasetMeta(outId);
    if (!meta) throw new Error("出力データセットが見つかりません");
    return meta;
  }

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

/**
 * 直列のステップ列を「1 本道のグラフ」にする（純関数）。
 *
 * 分析（分析ボード）で組み上げた手順をパイプラインに移すときに使う。
 * 2 入力のステップ（結合・ユニオン）は相手を定義に書いているので、
 * 相手用の起点ノードを脇に生やして辺でつなぐ ―― グラフでは入力は接続が決める。
 */
export function graphFromSteps(source: string, steps: TransformStep[]): PipelineGraph {
  const nodes: PipelineGraph["nodes"] = [];
  const edges: PipelineGraph["edges"] = [];
  let seq = 0;
  const add = (op: PipelineGraph["nodes"][number]["op"], x: number, y: number): string => {
    const id = `n${++seq}`;
    nodes.push({ id, op, x, y });
    return id;
  };

  let prev = add({ op: "source", dataset: source }, 0, 0);
  let x = 240;
  for (const s of steps) {
    if (s.op === "join") {
      const side = add({ op: "source", dataset: s.dataset }, x, 160);
      const cur = add({ op: "join", kind: s.kind, on: s.on }, x, 0);
      edges.push({ from: prev, to: cur, handle: "left" });
      edges.push({ from: side, to: cur, handle: "right" });
      prev = cur;
    } else if (s.op === "union") {
      const side = add({ op: "source", dataset: s.dataset }, x, 160);
      const cur = add({ op: "union" }, x, 0);
      edges.push({ from: prev, to: cur });
      edges.push({ from: side, to: cur });
      prev = cur;
    } else {
      const cur = add({ op: "step", step: s }, x, 0);
      edges.push({ from: prev, to: cur });
      prev = cur;
    }
    x += 240;
  }
  return { nodes, edges, outputNode: prev };
}
