import { NextResponse } from "next/server";
import { z } from "zod";
import { contourStep } from "@/lib/ontology/schema";
import { contourChart } from "@/lib/contour/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  path: z.object({ source: z.string().min(1), steps: z.array(contourStep) }),
  step: z.number().int().nonnegative(),
});

/** POST { path, step } → chart ボードの描画データ（軸ごとの集計値）を返す。 */
export const POST = withValidation(body, async ({ path, step }) => {
  const data = await contourChart(path, step);
  return NextResponse.json({ ok: true, data });
});
