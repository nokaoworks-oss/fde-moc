import { NextResponse } from "next/server";
import { visibleCheckHits } from "@/lib/accounts/context";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/checks/hits → データの妥当性検証に引っかかっているもの（issue 管理に出す）。
 *
 * ルールそのもの（`/api/checks`）は管理者向け。こちらは **結果だけ** で、
 * 読めない型のルールは出さず、件数・代表例は見えてよい行で数える（業務の担当者にも開く口）。
 */
async function getRoute() {
  return NextResponse.json({ hits: await visibleCheckHits() });
}

export const GET = withRoute(getRoute);
