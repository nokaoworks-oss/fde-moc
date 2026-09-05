import { NextResponse } from "next/server";
import { runChecks } from "@/lib/ci/checks";
import { currentBranch } from "@/lib/branches/context";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ワークスペース状態: 現在ブランチ＋検証（CI/CD）の合否サマリ。
 * データリネージ等のトップパネルに表示する（定義=Git・検証=CI の現在地）。
 * 返すのは作業空間のブランチ。アプリ自身のリポジトリの HEAD ではない。
 */
async function getRoute() {
  const branch = await currentBranch();
  const { results, ok } = await runChecks();
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  return NextResponse.json({ branch, ok, passed, failed });
}

export const GET = withRoute(getRoute);
