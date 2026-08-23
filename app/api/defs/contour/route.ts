import { NextResponse } from "next/server";
import { z } from "zod";
import { contourDef } from "@/lib/ontology/schema";
import { writeContourDef } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ contour: contourDef });

/** コンター（分析パス）を defs/contours に保存する。起点データセットの実在を確認。 */
export const POST = withValidation(body, async ({ contour }) => {
  const datasets = await listDatasets();
  if (!datasets.some((d) => d.id === contour.source)) {
    return NextResponse.json({ error: "起点データセットが見つかりません" }, { status: 400 });
  }
  const saved = await writeContourDef(contour);
  return NextResponse.json({ ok: true, id: saved.id });
});
