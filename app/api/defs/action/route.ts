import { NextResponse } from "next/server";
import { z } from "zod";
import { actionDef } from "@/lib/ontology/schema";
import { writeActionDef, loadRegistry } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ action: actionDef });

/** ノーコードのアクション追加: アクション部品を defs/actions に保存する。 */
export const POST = withValidation(body, async ({ action }) => {
  const reg = await loadRegistry();
  if (!reg.objects.some((o) => o.type === action.object)) {
    return NextResponse.json({ error: "unknown object type" }, { status: 400 });
  }

  const saved = await writeActionDef(action);
  return NextResponse.json({ ok: true, id: saved.id });
});
