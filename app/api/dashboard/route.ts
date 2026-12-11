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
  const dash = await computeDashboard(id, chosen);
  // 名指しされたのに無い。先頭のアプリを黙って返すと、選んだものと違うものが出る
  if (!dash) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(dash);
}

export const GET = withRoute(getRoute);
