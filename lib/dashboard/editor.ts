import type { DashboardTile } from "@/lib/ontology/schema";

/**
 * 業務アプリの定義と、エディタが扱う形の相互変換（純関数）。
 *
 * ここが「フィールドを1つずつ書き写す」形になっていると、定義に項目が増えたときに
 * 書き写し漏れが起き、**保存のたびに黙って設定が消える**。
 * 実際 limit がそれで落ちていた。だから丸ごと持ち回り、変換は viz の別名だけにする。
 *
 * もう一点。エディタが編集してよいのは**定義**であって、パラメータを当てはめた
 * 計算結果ではない。計算結果を保存し直すと "$year" のような参照が、そのとき
 * 選ばれていた値に焼き付いて壊れる（会計年度を切り替えても数字が変わらなくなる）。
 */

/** 画面では件数カードを kpi と呼ぶ（定義では stat）。 */
export type EditorViz = Exclude<DashboardTile["viz"], "stat"> | "kpi";
export type EditorTile = Omit<DashboardTile, "viz"> & { viz: EditorViz };

/** 定義 → エディタ。丸ごと持ち回るので、知らない項目も落ちない。 */
export function toEditorTiles(def: readonly DashboardTile[]): EditorTile[] {
  return def.map((t) => ({ ...t, viz: t.viz === "stat" ? "kpi" : t.viz }));
}

/** エディタ → 定義（保存する形）。 */
export function toDefTiles(tiles: readonly EditorTile[]): DashboardTile[] {
  return tiles.map((t) => ({ ...t, viz: t.viz === "kpi" ? "stat" : t.viz }) as DashboardTile);
}
