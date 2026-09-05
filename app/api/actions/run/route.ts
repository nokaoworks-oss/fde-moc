import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { applyAction } from "@/lib/actions/engine";
import { applyRules } from "@/lib/rules/engine";
import { getObject } from "@/lib/ontology/store";
import { fireInstanceTriggers } from "@/lib/triggers/engine";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  actionId: z.string().min(1),
  type: z.string().min(1),
  id: z.string().min(1),
});

/** POST { actionId, type, id } → アクション部品を実行し、依存ルールを再計算。 */
async function postRoute(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { actionId, type, id } = parsed.data;
  const reg = await loadRegistry();
  const prev = (await getObject(type, id))?.attrs ?? null;
  const result = await applyAction(reg.actions, actionId, type, id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  await applyRules(reg.rules);
  // アクションで状態が変わったら、後続の属性変化トリガーを発火（状態遷移の自動化連鎖）
  const after = (await getObject(type, id))?.attrs ?? {};
  const fired = await fireInstanceTriggers(reg, "object.changed", type, id, after, prev);
  return NextResponse.json({ ok: true, fired });
}

export const POST = withRoute(postRoute);
