import { referencedIds } from "@/lib/datasets/transform";
import { referencedDatasetsOfGraph } from "@/lib/datasets/pipeline-graph";
import type { PipelineDef } from "@/lib/ontology/schema";

/**
 * 「出力データセット → それが直接使っている入力データセット」の対応。
 *
 * リネージの最新性判定とスケジュールの『作り直す対象があるか』は、
 * **同じ依存関係を見なければならない**。別々に組むと、画面は「古い」と言うのに
 * スケジュールは「最新です」と言う、という食い違いが起きる。
 */
export function datasetDeps(pipelines: PipelineDef[]): Map<string, string[]> {
  const depsOf = new Map<string, string[]>();
  for (const p of pipelines) {
    if (p.kind === "transform") depsOf.set(p.output.dataset, referencedIds(p.spec));
    else if (p.kind === "graph") depsOf.set(p.output.dataset, referencedDatasetsOfGraph(p.graph));
  }
  return depsOf;
}
