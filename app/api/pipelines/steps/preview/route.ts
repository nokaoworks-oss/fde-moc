import { NextResponse } from "next/server";
import { z } from "zod";
import { transformStep } from "@/lib/ontology/schema";
import { previewSteps } from "@/lib/datasets/transform";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  source: z.string().min(1),
  steps: z.array(transformStep),
  upto: z.number().int().nonnegative(),
});

/** POST { source, steps, upto } → 加工を先頭 upto ステップまで適用した結果をプレビュー。 */
export const POST = withValidation(body, async ({ source, steps, upto }) => {
  const preview = await previewSteps(source, steps, upto);
  return NextResponse.json({ ok: true, ...preview });
});
