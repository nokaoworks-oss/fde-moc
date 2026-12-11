import { NextResponse } from "next/server";
import { computeDashboard } from "@/lib/dashboard/compute";
import { runWithTenant } from "@/lib/tenants/context";
import { findPublic, publicTenant } from "@/lib/publish/store";
import { isPublishable } from "@/lib/publish/view";
import { publicAccess } from "@/lib/accounts/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 一般公開のダッシュボード。**アカウントを持たない人が開く唯一の口**。
 *
 * `withRoute` を通さない ―― あれはログインと権限を要求する。ここは要求しないので、
 * 代わりに守るものを 1 つずつ明示する:
 *
 *  1. 鍵が合っているものだけ（`findPublic`）。止めれば行ごと消えて即座に効かなくなる
 *  2. 置き場は **設定で決める**（`FDEMOC_PUBLIC_TENANT`）。要求の本文からは決めない
 *  3. 行をそのまま出すウィジェットは落とす（`isPublishable`）
 *  4. 検索エンジンに載せない（`X-Robots-Tag`）
 *
 * ここだけ素通しなので、足すときは「公開してよいか」を必ず先に考えること。
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const key = sp.get("key") ?? "";
  // 鍵の形が違う時点で止める（DB を引く前に落とす）
  if (!/^[0-9a-f]{64}$/.test(key))
    return NextResponse.json({ error: "not found" }, { status: 404 });

  const chosen: Record<string, string> = {};
  for (const [k, v] of sp) if (k.startsWith("p_")) chosen[k.slice(2)] = v;

  const body = await runWithTenant(publicTenant(), async () => {
    const row = await findPublic(key);
    if (!row) return null;
    const dash = await computeDashboard(row.dashboardId, chosen, publicAccess(row.dashboardId));
    // 公開した後でアプリが消された。**空のページを出さない** ――
    // 「中身が無い」と「公開されていない」は見ている人には区別がつかないし、
    // 同じ id で別のアプリが作り直されたら、誰も承認していない中身が出てしまう
    if (!dash) return null;
    return {
      title: dash.title,
      note: row.note,
      params: dash.params,
      // 落としたものは **数だけ**伝える。何を落としたかは公開側に知らせない
      tiles: dash.tiles.filter((t) => isPublishable(t.viz)),
      hidden: dash.tiles.filter((t) => !isPublishable(t.viz)).length,
    };
  });

  if (!body) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(body, {
    headers: { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" },
  });
}
