import { NextResponse } from "next/server";
import { z } from "zod";
import { contourPath } from "@/lib/ontology/schema";
import { contourColumns } from "@/lib/contour/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  analysis: z.object({ paths: z.array(contourPath).min(1) }),
  pathId: z.string().min(1),
});

/**
 * POST { analysis, pathId } → ボードごとの入力列。
 * 問い合わせを投げないので、ボードを直すたびに呼んでよい。
 */
export const POST = withValidation(body, async ({ analysis, pathId }) => {
  const columns = await contourColumns(analysis, pathId);
  return NextResponse.json({ ok: true, columns });
});
