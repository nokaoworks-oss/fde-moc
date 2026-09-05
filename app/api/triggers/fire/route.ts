import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { fireTriggerNow } from "@/lib/triggers/engine";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ triggerId: z.string().min(1) });

/**
 * POST { triggerId } → そのトリガーを今すぐ評価し、対象型の全件からフィルタ成立分に効果を適用。
 * schedule の定期監視モック・webhook（外部API連携）・手動「今すぐ実行」の共通入口。
 */
async function postRoute(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const reg = await loadRegistry();
  const fired = await fireTriggerNow(reg, parsed.data.triggerId);
  return NextResponse.json({ ok: true, fired });
}

export const POST = withRoute(postRoute);
