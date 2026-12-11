import { NextResponse } from "next/server";
import { z } from "zod";
import { contourPath } from "@/lib/ontology/schema";
import { contourChart } from "@/lib/contour/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  analysis: z.object({ paths: z.array(contourPath).min(1) }),
  pathId: z.string().min(1),
  step: z.number().int().nonnegative(),
});

/** POST { analysis, pathId, step } → chart ボードの描画データ（軸ごとの集計値）を返す。 */
export const POST = withValidation(body, async ({ analysis, pathId, step }) => {
  const data = await contourChart(analysis, pathId, step);
  return NextResponse.json({ ok: true, data });
});
