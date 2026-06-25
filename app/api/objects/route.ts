import { NextResponse } from "next/server";
import { getObjects, upsertObject, getObject } from "@/lib/ontology/store";
import { recomputePayments } from "@/lib/pipeline/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/objects?type=resident → そのtypeの全オブジェクト */
export async function GET(req: Request) {
  const type = new URL(req.url).searchParams.get("type");
  if (!type) return NextResponse.json({ error: "type required" }, { status: 400 });
  return NextResponse.json({ objects: await getObjects(type) });
}

/**
 * POST /api/objects  { type, id, key, value }
 * 単一属性を更新。被害調査(damage_survey)の更新時は支援金を自動再算定（連鎖）。
 */
export async function POST(req: Request) {
  const { type, id, key, value } = await req.json();
  if (!type || !id || !key) {
    return NextResponse.json({ error: "type,id,key required" }, { status: 400 });
  }
  const obj = await getObject(type, id);
  if (!obj) return NextResponse.json({ error: "not found" }, { status: 404 });
  obj.attrs[key] = value;
  await upsertObject(type, id, obj.attrs);

  let recomputed = 0;
  if (type === "damage_survey") recomputed = await recomputePayments();
  return NextResponse.json({ ok: true, recomputed });
}
