import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { withRoute } from "@/lib/api/with-validation";
import { redactRegistry } from "@/lib/connections/redact";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 宣言的定義（オブジェクト/パイプライン/ダッシュボード）を返す。UI はこれを唯一の真実に描画する。
 * 接続の認証ヘッダの値だけは落とす（redactRegistry）。
 */
async function getRoute() {
  return NextResponse.json(redactRegistry(await loadRegistry()));
}

export const GET = withRoute(getRoute);
