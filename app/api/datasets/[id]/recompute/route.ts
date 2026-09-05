import { NextResponse } from "next/server";
import { recomputeDataset } from "@/lib/datasets/transform";
import { loadRegistry } from "@/lib/defs/loader";
import { fireDatasetUpdated, type TriggerFireResult } from "@/lib/triggers/engine";
import { sendOnDatasetUpdated, type ConnectionSendResult } from "@/lib/connections/engine";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** データセットを再計算し、依存する派生データセットも連鎖的に再計算する。 */
async function postRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const recomputed = await recomputeDataset(id);
    // 更新された各データセットの dataset.updated トリガー発火／双方向コネクションの自動送信
    const reg = await loadRegistry();
    const fired: TriggerFireResult[] = [];
    const sent: ConnectionSendResult[] = [];
    const updatedIds = new Set([id, ...recomputed.map((r) => r.id)]);
    for (const dsId of updatedIds) {
      fired.push(...(await fireDatasetUpdated(reg, dsId)));
      sent.push(...(await sendOnDatasetUpdated(reg, dsId)));
    }
    return NextResponse.json({ ok: true, recomputed, fired, sent });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "再計算に失敗しました" },
      { status: 422 },
    );
  }
}

export const POST = withRoute(postRoute);
