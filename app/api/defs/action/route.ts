import { NextResponse } from "next/server";
import { z } from "zod";
import { actionDef } from "@/lib/ontology/schema";
import { writeActionDef, loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ action: actionDef });

/** ノーコードのアクション追加: アクション部品を defs/actions に保存する。 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { action } = parsed.data;

  const reg = await loadRegistry();
  if (!reg.objects.some((o) => o.type === action.object)) {
    return NextResponse.json({ error: "unknown object type" }, { status: 400 });
  }

  const saved = await writeActionDef(action);
  return NextResponse.json({ ok: true, id: saved.id });
}
