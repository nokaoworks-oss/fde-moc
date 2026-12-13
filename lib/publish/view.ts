import type { TileViz } from "@/lib/ontology/schema";

/**
 * 一般公開のダッシュボードで「何を出してよいか」の判断（純関数・副作用なし）。
 *
 * 公開の相手は **アカウントを持たない人**なので、アクセス権の関門は一切かからない。
 * だから判断をここに切り出して、目で読めるようにする。
 *
 * ## 出さないもの
 * 行をそのまま出すウィジェット（表・入力）は公開しない。業務アプリは
 * **アプリ単位**で配る作りなので、中の表ウィジェットは配っていない型の行も出す
 * （`dashboardLeaks` が挙げている、意図して開けた穴）。作業空間の中なら
 * 「配った相手」に限られるが、公開すると相手が限られない。
 *
 * ## 自動では直さないもの
 * まとまりごとの件数（棒・円）は、まとまりが小さいと個人が特定されうる
 * （「この地区の死者 1 名」）。**これは機械では決められない** ―― 死者数のように
 * 小さくても公表すべき数はあるし、逆に 5 件でも特定される場合がある。
 * だから **件数を人に見せて、公開するかどうかは人に決めさせる**（`groupRisk`）。
 * 勝手に伏せると、伏せたことに誰も気づかないまま「正しい統計」として出回る。
 */

/** 行をそのまま出す種別。公開しない。 */
const ROW_VIZ: TileViz[] = ["table", "form", "field"];

export function isPublishable(viz: TileViz): boolean {
  return !ROW_VIZ.includes(viz);
}

export function whyNotPublishable(viz: TileViz): string | null {
  if (viz === "table") return "表は行をそのまま出すので公開しません";
  if (viz === "form" || viz === "field") return "入力欄は公開しません";
  return null;
}

/** 公開するまとまりの危うさ。判断の材料であって、判定ではない。 */
export type GroupRisk = {
  /** まとまりの数。 */
  groups: number;
  /** いちばん小さいまとまりの件数。 */
  smallest: number;
  /** 件数が 1 のまとまりの数（＝その 1 件が誰か分かりうる）。 */
  singletons: number;
};

export function groupRisk(data: readonly { key: string; count: number }[]): GroupRisk | null {
  if (data.length === 0) return null;
  const counts = data.map((d) => d.count);
  return {
    groups: data.length,
    smallest: Math.min(...counts),
    singletons: counts.filter((c) => c <= 1).length,
  };
}

/**
 * 公開しているのに、指しているアプリがもう無いもの（画面と CI で共用）。
 *
 * 公開を止めれば鍵は消えるが、**アプリのほうを消しても公開の行は残る**。
 * 残った行は空のページを出すだけでなく、同じ id でアプリを作り直されたら
 * 誰も承認していない中身をそのリンクから出す。黙って腐らせずに挙げる
 * （業務の参照切れ＝`danglingScopeRefs` と同じ構え）。
 */
export function danglingPublications(
  published: readonly { key: string; dashboardId: string }[],
  knownDashboards: readonly string[],
): string[] {
  const known = new Set(knownDashboards);
  return published.filter((p) => !known.has(p.dashboardId)).map((p) => p.dashboardId);
}
