import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation } from "@/lib/api/with-validation";
import { loadRegistry } from "@/lib/defs/loader";
import { fetchMap } from "@/lib/mindmap/client";
import { mindMap } from "@/lib/mindmap/schema";
import { proposeFromMap } from "@/lib/mindmap/propose";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 要件マップから下書きを作る。**読むだけで、何も書かない**。
 *
 * 入力は 2 通り。接続先から id で取るのが本筋（ノード id が保存されたそのままなので
 * 読み直しの突き合わせが効く）。貼り付けは接続が無い環境と、手元での確認のため。
 */
const body = z.union([
  z.object({ mapId: z.string().min(1) }),
  z.object({ map: mindMap }),
]);

export const POST = withValidation(body, async (input) => {
  const map = "mapId" in input ? await fetchMap(input.mapId) : input.map;
  const reg = await loadRegistry();
  const proposal = proposeFromMap(map.doc, reg.requirementMapping, reg.objects);
  return NextResponse.json({
    documentId: map.id,
    documentLabel: map.title,
    mapping: reg.requirementMapping,
    ...proposal,
  });
});
