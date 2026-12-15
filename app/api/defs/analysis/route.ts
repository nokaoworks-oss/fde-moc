import { NextResponse } from "next/server";
import { z } from "zod";
import { contourDef } from "@/lib/ontology/schema";
import { writeContourDef } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ contour: contourDef });

export const POST = withValidation(body, async ({ contour }) => {
  const datasets = await listDatasets();
  const dsIds = new Set(datasets.map((d) => d.id));
  const pathIds = new Set(contour.paths.map((p) => p.id));
  for (const p of contour.paths) {
    if (p.from.kind === "dataset" && !dsIds.has(p.from.dataset))
      return NextResponse.json(
        { error: `パス「${p.label}」の起点データセットが見つかりません` },
        { status: 400 },
      );
    if (p.from.kind === "path" && !pathIds.has(p.from.path))
      return NextResponse.json(
        { error: `パス「${p.label}」の起点にしたパスが分析の中にありません` },
        { status: 400 },
      );
  }
  const saved = await writeContourDef(contour);
  return NextResponse.json({ ok: true, id: saved.id });
});
