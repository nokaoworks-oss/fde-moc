import { NextResponse } from "next/server";
import { buildLineage } from "@/lib/lineage/graph";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 来歴の全体図。**`data:raw` を持つ人だけ**（`api-gate.ts`）。
 *
 * raw のデータセット名・列名・行数をそのまま出すので、業務担当者には配れない。
 * 業務担当者に見せるぶんは `/api/lineage/view` で、
 * 管理者が切り出したファイル 1 本だけを返す。
 */
async function getRoute() {
  return NextResponse.json(await buildLineage());
}

export const GET = withRoute(getRoute);
