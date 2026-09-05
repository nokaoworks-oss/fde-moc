import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { getObject } from "@/lib/ontology/store";
import { availableActions, applyAction } from "@/lib/actions/engine";
import { applyRules } from "@/lib/rules/engine";
import { fireInstanceTriggers } from "@/lib/triggers/engine";
import { getActionAgent } from "@/lib/ai";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  type: z.string().min(1),
  id: z.string().min(1),
  instruction: z.string().min(1),
});

/**
 * POST { type, id, instruction } → 自然文の指示を、その時点で実行可能なアクション部品
 * から AI が選んで実行。部品 × AI の合わせ技（特定アクションの直書きなし）。
 */
async function postRoute(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { type, id, instruction } = parsed.data;

  const reg = await loadRegistry();
  const obj = await getObject(type, id);
  if (!obj) return NextResponse.json({ error: "not found" }, { status: 404 });

  const actions = availableActions(reg.actions, type, obj.attrs);
  const decision = await getActionAgent().decide({
    instruction,
    actions: actions.map((a) => ({ id: a.id, label: a.label })),
  });

  if (decision.kind === "none") {
    return NextResponse.json({ ok: false, message: decision.message });
  }

  const result = await applyAction(reg.actions, decision.actionId, type, id);
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.error });
  }
  await applyRules(reg.rules);
  const after = (await getObject(type, id))?.attrs ?? {};
  const fired = await fireInstanceTriggers(reg, "object.changed", type, id, after, obj.attrs);
  const ran = actions.find((a) => a.id === decision.actionId)?.label ?? decision.actionId;
  return NextResponse.json({ ok: true, ran, fired });
}

export const POST = withRoute(postRoute);
