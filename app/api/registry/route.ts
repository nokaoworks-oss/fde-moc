import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 宣言的定義（オブジェクト/パイプライン/ダッシュボード）をそのまま返す。UI はこれを唯一の真実に描画する。 */
export async function GET() {
  return NextResponse.json(await loadRegistry());
}
