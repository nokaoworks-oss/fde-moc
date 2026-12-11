import { NextResponse } from "next/server";
import { getObjectDetail } from "@/lib/ontology/detail";
import { withRoute } from "@/lib/api/with-validation";
import { requireObject, visibleRows } from "@/lib/accounts/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/object?type=&id= → オブジェクト詳細＋関連（前後リンク） */
async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type");
  const id = sp.get("id");
  if (!type || !id) {
    return NextResponse.json({ error: "type,id required" }, { status: 400 });
  }
  const access = await requireObject(type);
  const detail = await getObjectDetail(type, id);
  if (!detail) return NextResponse.json({ error: "not found" }, { status: 404 });
  if ((await visibleRows(type, [{ attrs: detail.attrs }], access)).length === 0)
    return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(detail);
}

export const GET = withRoute(getRoute);
