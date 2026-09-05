import { NextResponse } from "next/server";
import { computeDashboard } from "@/lib/dashboard/compute";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 業務アプリ（?id=、省略時は先頭）を実データで計算して返す。
 * アプリ一覧も併せて返すので、画面はこれ1本で切替できる。
 */
async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id") ?? undefined;
  // p_<name>=<value> を実行時パラメータとして受ける（年度選択など）
  const chosen: Record<string, string> = {};
  for (const [k, v] of sp) if (k.startsWith("p_")) chosen[k.slice(2)] = v;
  return NextResponse.json(await computeDashboard(id, chosen));
}

export const GET = withRoute(getRoute);
