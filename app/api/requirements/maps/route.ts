import { NextResponse } from "next/server";
import { listMaps, isMindmapConfigured } from "@/lib/mindmap/client";
import { errorResponse, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 自分の要件マップ一覧。接続が未設定なら「貼り付けで取り込む」に倒す。 */
async function getRoute() {
  if (!isMindmapConfigured()) return NextResponse.json({ configured: false, maps: [] });
  try {
    return NextResponse.json({ configured: true, maps: await listMaps() });
  } catch (e) {
    return errorResponse(e);
  }
}

export const GET = withRoute(getRoute);
