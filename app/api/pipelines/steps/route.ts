import { NextResponse } from "next/server";
import { z } from "zod";
import { transformStep } from "@/lib/ontology/schema";
import { saveSteps } from "@/lib/datasets/transform";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  source: z.string().min(1),
  steps: z.array(transformStep),
  name: z.string().min(1),
  editId: z.string().optional(), // 指定時は既存パイプラインを更新（編集再開）
});

/** POST { source, steps, name, editId? } → 加工ステップ列を出力データセットとして保存/更新。 */
export const POST = withValidation(body, async ({ source, steps, name, editId }) => {
  const dataset = await saveSteps(source, steps, name.trim(), editId);
  return NextResponse.json({ ok: true, dataset });
});
