import { NextResponse } from "next/server";
import { z } from "zod";
import { connectionDef } from "@/lib/ontology/schema";
import { writeConnectionDef } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ connection: connectionDef });

/** ノーコードのコネクション追加: データコネクション定義を defs/connections に保存する。 */
export const POST = withValidation(body, async ({ connection }) => {
  const saved = await writeConnectionDef(connection);
  return NextResponse.json({ ok: true, id: saved.id });
});
