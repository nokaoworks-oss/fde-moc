import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { listApps } from "@/lib/dashboard/compute";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 業務アプリの一覧（見出しだけ）。
 *
 * 中身は計算しない ―― 一覧を開くたびに全アプリ分の SQL が走ると、
 * アプリが増えるほど「どれを開くか選ぶ」画面が重くなる。
 */
async function getRoute() {
  return NextResponse.json({ apps: listApps(await loadRegistry()) });
}

export const GET = withRoute(getRoute);
