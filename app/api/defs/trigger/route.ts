import { NextResponse } from "next/server";
import { z } from "zod";
import { triggerDef } from "@/lib/ontology/schema";
import { writeTriggerDef, loadRegistry } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ trigger: triggerDef });

export const POST = withValidation(body, async ({ trigger }) => {
  const reg = await loadRegistry();
  if (!reg.objects.some((o) => o.type === trigger.on.object)) {
    return NextResponse.json({ error: "unknown object type" }, { status: 400 });
  }
  const eff = trigger.effect;
  const known =
    eff.kind === "action"
      ? reg.actions.some((a) => a.id === eff.action)
      : reg.flows.some((f) => f.id === eff.flow);
  if (!known) {
    return NextResponse.json({ error: "unknown action/flow" }, { status: 400 });
  }

  const saved = await writeTriggerDef(trigger);
  return NextResponse.json({ ok: true, id: saved.id });
});
