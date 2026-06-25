import { NextResponse } from "next/server";
import { z } from "zod";
import { attributeDef } from "@/lib/ontology/schema";
import { applyOntologyDiff } from "@/lib/defs/apply";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  objectType: z.string().min(1),
  attribute: attributeDef,
});

/**
 * ノーコードの属性追加: 人がフォームで入力した属性定義を defs に追記する。
 * AI確定と同じ applyOntologyDiff を通るため、UI・集計が同様に自動追従する。
 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { objectType, attribute } = parsed.data;
  const applied = await applyOntologyDiff({
    addAttributes: [{ objectType, attribute: { ...attribute, origin: "manual" } }],
  });
  return NextResponse.json({ ok: true, applied });
}
