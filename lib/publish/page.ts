import { z } from "zod";
import { computeDashboard } from "@/lib/dashboard/compute";
import { loadRegistry } from "@/lib/defs/loader";
import { runWithTenant } from "@/lib/tenants/context";
import { findPublic, publicTenant } from "@/lib/publish/store";
import { isPublishable } from "@/lib/publish/view";
import { publicAccess } from "@/lib/accounts/scope";
import type { ComputedTile } from "@/lib/dashboard/compute";

/**
 * 一般公開で出す中身。**公開ページと公開 API の唯一の出どころ。**
 *
 * 2 つの口（画面とAPI）が別々に「何を落とすか」を書くと、片方だけ直したときに
 * 静かに食い違う ―― 落とすのは個人が特定されうる一覧なので、食い違いは事故になる。
 *
 * **公開ページは写し（スナップショット）を返す。最新データで計算し直さない。**
 * 計算し直すと、管理者が件数を確かめて承認した後にデータが入れ替わっても、
 * 誰も承認していない中身が同じリンクから出続ける。写しなら、変えるには
 * 人がもう一度「公開内容を更新する」を押して、そのときの件数を確かめる。
 *
 * ここを通る関門（ログインを要求しない代わりに、守るものを 1 つずつ書く）:
 *  1. 鍵が合っているものだけ（`findPublic`）。止めれば行ごと消えて即座に効く
 *  2. 置き場は **設定で決める**（`FDEMOC_PUBLIC_TENANT`）。要求の本文からは決めない
 *  3. 行をそのまま出すウィジェットは落とす（写しを作る時点で `isPublishable`）
 *  4. 公開元のアプリが消えていたら出さない。写しは中身を固めるためのもので、
 *     アプリより長生きさせるためのものではない
 */

/** 写しの中身。DB には JSON にして入れる。 */
export type PublicSnapshot = {
  title: string;
  /** 絞り込みに何を使ったか。写しなので公開側では**変えられない**（文字で出すだけ）。 */
  params: { label: string; value: string }[];
  tiles: ComputedTile[];
  /** 落としたものは **数だけ**伝える。何を落としたかは公開側に知らせない */
  hidden: number;
};

/** 読み戻しは必ず検証する（境界は Zod。古い形の行が混ざっても黙って壊れない）。 */
const SnapshotSchema = z.object({
  title: z.string(),
  params: z.array(z.object({ label: z.string(), value: z.string() })),
  tiles: z.array(z.unknown()),
  hidden: z.number(),
});

export type PublicView = PublicSnapshot & {
  note: string;
  /** 写しを取った時刻。**公開ページに必ず出す** ―― 止まった数字を日付無しで出さない。 */
  snapshotAt: string;
};

/**
 * 公開する中身を、いまのデータから作る。**公開・更新のときだけ呼ぶ。**
 * 名指しされたアプリが無ければ null（別のアプリで代用しない）。
 */
export async function buildSnapshot(dashboardId: string): Promise<PublicSnapshot | null> {
  const dash = await computeDashboard(dashboardId, {}, publicAccess(dashboardId));
  if (!dash) return null;
  return {
    title: dash.title,
    params: dash.params.map((p) => ({ label: p.label, value: p.value })),
    tiles: dash.tiles.filter((t) => isPublishable(t.viz)),
    hidden: dash.tiles.filter((t) => !isPublishable(t.viz)).length,
  };
}

/** 公開ページに出すもの。**計算しない** ―― 保存してある写しをそのまま返す。 */
export async function publicView(key: string): Promise<PublicView | null> {
  // 鍵の形が違う時点で止める（DB を引く前に落とす）
  if (!/^[0-9a-f]{64}$/.test(key)) return null;

  return runWithTenant(publicTenant(), async () => {
    const row = await findPublic(key);
    if (!row || !row.snapshot) return null;

    // 公開元のアプリが消えていたら出さない。写しは中身を固めるためのもので、
    // 消えたアプリの代わりに生き残るためのものではない
    const reg = await loadRegistry();
    if (!reg.dashboards.some((d) => d.id === row.dashboardId)) return null;

    const parsed = SnapshotSchema.safeParse(JSON.parse(row.snapshot));
    if (!parsed.success) return null;

    return {
      title: parsed.data.title,
      params: parsed.data.params,
      tiles: parsed.data.tiles as ComputedTile[],
      hidden: parsed.data.hidden,
      note: row.note,
      snapshotAt: row.snapshotAt,
    };
  });
}
