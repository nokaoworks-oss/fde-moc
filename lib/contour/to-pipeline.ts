import type { ContourPathDef, PipelineGraph, TransformStep } from "@/lib/ontology/schema";
import { graphFromSteps } from "@/lib/datasets/pipeline-graph";

/**
 * 分析のパスを「起点データセット＋加工の列」に均す（純関数・副作用なし）。
 *
 * 起点が別のパスなら、データセットに当たるまで遡って手順をつなげる。
 * 図のボードは表示専用なので落ちる ―― パイプラインは表を作るところまでで、
 * 何枚落ちたかは返して画面に出す（黙って消すと、移したつもりで図が消える）。
 */
export function flattenContourPath(
  paths: ContourPathDef[],
  pathId: string,
): { source: string; steps: TransformStep[]; charts: number } {
  const first = paths.find((p) => p.id === pathId);
  if (!first) throw new Error("パスが見つかりません");

  const seen = new Set<string>();
  const chain: ContourPathDef[] = [];
  let cur = first;
  let source = "";
  for (;;) {
    if (seen.has(cur.id)) throw new Error("パスの起点が循環しています");
    seen.add(cur.id);
    chain.unshift(cur);
    const from = cur.from;
    if (from.kind === "dataset") {
      source = from.dataset;
      break;
    }
    const up = paths.find((p) => p.id === from.path);
    if (!up) throw new Error(`パス「${cur.label}」の起点にしたパスが見つかりません`);
    cur = up;
  }

  const steps: TransformStep[] = [];
  let charts = 0;
  for (const p of chain) {
    for (const s of p.steps) {
      if ("board" in s) charts++;
      else steps.push(s);
    }
  }
  return { source, steps, charts };
}

/** パスを 1 本道のパイプライングラフにする（純関数）。 */
export function graphFromContourPath(
  paths: ContourPathDef[],
  pathId: string,
): { graph: PipelineGraph; charts: number } {
  const { source, steps, charts } = flattenContourPath(paths, pathId);
  return { graph: graphFromSteps(source, steps), charts };
}
