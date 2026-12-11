import { NextResponse } from "next/server";
import { z } from "zod";
import { contourPath } from "@/lib/ontology/schema";
import { graphFromContourPath } from "@/lib/contour/to-pipeline";
import { saveGraph } from "@/lib/datasets/pipeline-graph";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  analysis: z.object({ paths: z.array(contourPath).min(1) }),
  pathId: z.string().min(1),
  name: z.string().min(1),
});

/**
 * POST { analysis, pathId, name } → パスをパイプラインに移す。
 *
 * 分析は読み取り専用の探索で、パイプラインは残す流れ。
 * 試して固まった手順をこちらへ移すと、出力データセットができて
 * 上流が変われば追従する（分析のまま置くと誰も再計算しない）。
 */
export const POST = withValidation(body, async ({ analysis, pathId, name }) => {
  const { graph, charts } = graphFromContourPath(analysis.paths, pathId);
  const meta = await saveGraph(graph, name);
  return NextResponse.json({ ok: true, dataset: meta, charts });
});
