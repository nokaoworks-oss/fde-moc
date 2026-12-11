import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { loadRegistry, setEditLock } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 締めの一覧。 */
async function getRoute() {
  return NextResponse.json({ locks: (await loadRegistry()).editLocks });
}

const body = z.object({
  dataset: z.string().min(1),
  label: z.string().min(1),
  column: z.string().min(1),
  /** 空文字なら締めを解除する。 */
  until: z.string(),
  reason: z.string().optional(),
});

/** 締めの設定・解除。 */
export const POST = withValidation(body, async (data) => {
  const meta = await getDatasetMeta(data.dataset);
  if (!meta) return NextResponse.json({ error: "データセットがありません" }, { status: 404 });
  // 派生データセットは再計算で作り直される。締めても上流が変われば書き換わるので、
  // 守れない締めを掛けさせない（掛けられると「締めたつもり」になるのが一番まずい）。
  if (meta.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットはロックできません（元の取込元データセットをロックしてください）" },
      { status: 400 },
    );
  if (data.until.trim() && !meta.columns.some((c) => c.name === data.column))
    return NextResponse.json(
      { error: `「${meta.name}」に列「${data.column}」がありません` },
      { status: 400 },
    );
  await setEditLock(data);
  return NextResponse.json({ ok: true });
});

export const GET = withRoute(getRoute);
