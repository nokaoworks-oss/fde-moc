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

export { transformSpec, type TransformSpec } from "@/lib/ontology/schema";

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



function depsOfPipe(p: PipelineDef): string[] {
  if (p.kind === "transform") return referencedIds(p.spec);
  if (p.kind === "graph") return referencedDatasetsOfGraph(p.graph);
  return [];
}

async function rebuildOutput(p: PipelineDef, dsId: string): Promise<number> {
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

  const pipeByOutput = new Map<string, PipelineDef>();
  for (const p of reg.pipelines)
    if (p.kind === "transform" || p.kind === "graph")
      pipeByOutput.set(p.output.dataset, p);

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

  const results: { id: string; name: string; rowCount: number }[] = [];
  const done = new Set<string>();
  const failures: unknown[] = [];
  const stale = new Set<string>();
  while (done.size < inScope.size) {
    let progressed = false;
    for (const dsId of inScope) {
      if (done.has(dsId)) continue;
      const pipe = pipeByOutput.get(dsId);
      const deps = pipe ? depsOfPipe(pipe).filter((r) => inScope.has(r)) : [];
      if (!deps.every((r) => done.has(r))) continue;
      if (pipe && byId.has(dsId)) {
        if (deps.some((r) => stale.has(r))) {
          stale.add(dsId);
        } else {
          const st = Date.now();
          try {
            const rowCount = await rebuildOutput(pipe, dsId);
            const name = byId.get(dsId)?.name ?? dsId;
            results.push({ id: dsId, name, rowCount });
            onStep?.({ id: dsId, name, rowCount, ms: Date.now() - st, startedAt: new Date(st).toISOString() });
          } catch (e) {
            stale.add(dsId);
            failures.push(e);
          }
        }
      }
      done.add(dsId);
      progressed = true;
    }
    if (!progressed) break;
  }

  for (const p of reg.pipelines) {
    if (p.kind !== "objectify" || !inScope.has(p.source)) continue;
    if (stale.has(p.source)) continue;
    const st = Date.now();
    try {
      const r = await runObjectify(p);
      const name = `${p.label}（→${r.target}）`;
      results.push({ id: p.id, name, rowCount: r.count });
      onStep?.({ id: p.id, name, rowCount: r.count, ms: Date.now() - st, startedAt: new Date(st).toISOString() });
    } catch (e) {
      failures.push(e);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1)
    throw new Error(failures.map((e) => (e instanceof Error ? e.message : String(e))).join(" / "));
  return results;
}
