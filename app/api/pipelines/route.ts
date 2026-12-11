import { NextResponse } from "next/server";
import { z } from "zod";
import { pipelineGraph } from "@/lib/ontology/schema";
import { saveGraph } from "@/lib/datasets/pipeline-graph";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  graph: pipelineGraph,
  name: z.string().min(1),
  editId: z.string().optional(), // 指定時は既存パイプラインを更新（同じ出力を作り直す）
});

/** ノードグラフ・パイプラインを保存（出力ノードをデータセット化＋定義を defs に保存）。 */
export const POST = withValidation(body, async ({ graph, name, editId }) => {
  const dataset = await saveGraph(graph, name.trim(), editId);
  return NextResponse.json({ ok: true, dataset });
});
