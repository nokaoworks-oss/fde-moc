import { NextResponse } from "next/server";
import { z } from "zod";
import { contourPath } from "@/lib/ontology/schema";
import { previewContour } from "@/lib/contour/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  analysis: z.object({ paths: z.array(contourPath).min(1) }),
  pathId: z.string().min(1),
  upto: z.number().int().nonnegative(),
});

export const POST = withValidation(body, async ({ analysis, pathId, upto }) => {
  const preview = await previewContour(analysis, pathId, upto);
  return NextResponse.json({ ok: true, ...preview });
});
