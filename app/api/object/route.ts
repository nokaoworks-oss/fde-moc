import { NextResponse } from "next/server";
import { getObjectDetail } from "@/lib/ontology/detail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/object?type=&id= → オブジェクト詳細＋関連（前後リンク） */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type");
  const id = sp.get("id");
  if (!type || !id) {
    return NextResponse.json({ error: "type,id required" }, { status: 400 });
  }
  const detail = await getObjectDetail(type, id);
  if (!detail) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(detail);
}
