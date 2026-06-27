import { NextResponse } from "next/server";
import { z } from "zod";
import { linkDef } from "@/lib/ontology/schema";
import { addLinkToObject, loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  objectType: z.string().min(1),
  link: linkDef,
});

/** ノーコードの関係追加: オブジェクト定義に新しいリンク型を足す。 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { objectType, link } = parsed.data;

  // 自身・相手オブジェクトが実在するか検証（壊れた関係を作らない）
  const reg = await loadRegistry();
  const types = new Set(reg.objects.map((o) => o.type));
  if (!types.has(objectType) || !types.has(link.to)) {
    return NextResponse.json({ error: "unknown object type" }, { status: 400 });
  }

  const result = await addLinkToObject(objectType, link);
  return NextResponse.json({ ok: true, ...result });
}
