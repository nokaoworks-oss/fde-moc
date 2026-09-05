import { NextResponse } from "next/server";
import { runChecks } from "@/lib/ci/checks";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 検証（CI）の実行: 定義整合性・取込マッピング・検索性能をまとめて確認。 */
async function getRoute() {
  return NextResponse.json(await runChecks());
}

export const GET = withRoute(getRoute);
