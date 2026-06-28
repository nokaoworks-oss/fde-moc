import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { applyAction } from "@/lib/actions/engine";
import { applyRules } from "@/lib/rules/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  actionId: z.string().min(1),
  type: z.string().min(1),
  id: z.string().min(1),
});

/** POST { actionId, type, id } → アクション部品を実行し、依存ルールを再計算。 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { actionId, type, id } = parsed.data;
  const reg = await loadRegistry();
  const result = await applyAction(reg.actions, actionId, type, id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  await applyRules(reg.rules);
  return NextResponse.json({ ok: true });
}
