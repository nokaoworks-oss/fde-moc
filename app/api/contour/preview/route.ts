import { NextResponse } from "next/server";
import { z } from "zod";
import { contourStep } from "@/lib/ontology/schema";
import { previewContour } from "@/lib/contour/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  path: z.object({ source: z.string().min(1), steps: z.array(contourStep) }),
  upto: z.number().int().nonnegative(),
});

/** POST { path, upto } → 起点データセットに upto 個のボードを適用した結果をプレビュー。 */
export const POST = withValidation(body, async ({ path, upto }) => {
  const preview = await previewContour(path, upto);
  return NextResponse.json({ ok: true, ...preview });
});
