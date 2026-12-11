import { computeDashboard } from "@/lib/dashboard/compute";
import { runWithTenant } from "@/lib/tenants/context";
import { findPublic, publicTenant } from "@/lib/publish/store";
import { isPublishable } from "@/lib/publish/view";
import { publicAccess } from "@/lib/accounts/scope";
import type { ComputedTile, ResolvedParam } from "@/lib/dashboard/compute";

/**
 * 一般公開で出す中身。**公開ページと公開 API の唯一の出どころ。**
 *
 * 2 つの口（画面とAPI）が別々に「何を落とすか」を書くと、片方だけ直したときに
 * 静かに食い違う ―― 落とすのは個人が特定されうる一覧なので、食い違いは事故になる。
 *
 * ここを通る関門（ログインを要求しない代わりに、守るものを 1 つずつ書く）:
 *  1. 鍵が合っているものだけ（`findPublic`）。止めれば行ごと消えて即座に効く
 *  2. 置き場は **設定で決める**（`FDEMOC_PUBLIC_TENANT`）。要求の本文からは決めない
 *  3. 行をそのまま出すウィジェットは落とす（`isPublishable`）
 *  4. 名指しされたアプリが無ければ null（別のアプリで代用しない）
 */
export type PublicView = {
  title: string;
  note: string;
  params: ResolvedParam[];
  tiles: ComputedTile[];
  /** 落としたものは **数だけ**伝える。何を落としたかは公開側に知らせない */
  hidden: number;
};

export async function publicView(
  key: string,
  chosen: Record<string, string>,
): Promise<PublicView | null> {
  // 鍵の形が違う時点で止める（DB を引く前に落とす）
  if (!/^[0-9a-f]{64}$/.test(key)) return null;

  return runWithTenant(publicTenant(), async () => {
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
      tiles: dash.tiles.filter((t) => isPublishable(t.viz)),
      hidden: dash.tiles.filter((t) => !isPublishable(t.viz)).length,
    };
  });
}

/** URL の `p_xxx=...` を絞り込みの選択に直す。画面と API で同じ読み方をする。 */
export function chosenFromParams(sp: Iterable<[string, string]>): Record<string, string> {
  const chosen: Record<string, string> = {};
  for (const [k, v] of sp) if (k.startsWith("p_")) chosen[k.slice(2)] = v;
  return chosen;
}
