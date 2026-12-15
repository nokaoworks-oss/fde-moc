import { referencedIds } from "@/lib/datasets/transform";
import { referencedDatasetsOfGraph } from "@/lib/datasets/pipeline-graph";
import type { PipelineDef } from "@/lib/ontology/schema";

export function datasetDeps(pipelines: PipelineDef[]): Map<string, string[]> {
  const depsOf = new Map<string, string[]>();
  for (const p of pipelines) {
    if (p.kind === "transform") depsOf.set(p.output.dataset, referencedIds(p.spec));
    else if (p.kind === "graph") depsOf.set(p.output.dataset, referencedDatasetsOfGraph(p.graph));
  }
  return depsOf;
}
