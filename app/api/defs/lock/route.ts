import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { loadRegistry, setEditLock } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ロックの一覧。 */
async function getRoute() {
  return NextResponse.json({ locks: (await loadRegistry()).editLocks });
}

const body = z.object({
  dataset: z.string().min(1),
  label: z.string().min(1),
  /** ロックするか否か。掛けるとそのデータセットの全行が動かせなくなる。 */
  locked: z.boolean(),
});

/** ロックの設定・解除。 */
export const POST = withValidation(body, async (data) => {
  const meta = await getDatasetMeta(data.dataset);
  if (!meta) return NextResponse.json({ error: "データセットがありません" }, { status: 404 });
  // 派生データセットは再計算で作り直される。ロックしても上流が変われば書き換わるので、
  // 守れないロックを掛けさせない（掛けられると「ロックしたつもり」になるのが一番まずい）。
  if (meta.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットはロックできません（元の取込元データセットをロックしてください）" },
      { status: 400 },
    );
  await setEditLock(data);
  return NextResponse.json({ ok: true });
});

export const GET = withRoute(getRoute);
