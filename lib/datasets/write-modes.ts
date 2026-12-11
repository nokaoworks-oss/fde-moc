/**
 * データセットへの **書き込み方** の呼び名と説明。**ここが唯一の真実。**
 *
 * 同じ振る舞いなのに画面ごとに違う名前が付いていた ――
 * 取り込み画面は「全レコード置換」、同じ画面の完了メッセージは「全置換」、
 * データ接続画面は「Snapshot」、その実行結果は「洗い替え」。
 * どれも中では同じ `replaceImportedRows` を呼んでいる。
 * 利用者には別の機能に見えるので、呼び名は 1 か所で決める。
 *
 * **このファイルはクライアントにも載る。** ストア（fs/duckdb）を import しないこと。
 */
export type WriteMode = "replace" | "append" | "merge";

export const WRITE_MODES: Record<WriteMode, { label: string; desc: string }> = {
  replace: {
    label: "全置換",
    desc: "既存の全行を削除し、新しい行で置き換えます（洗い替え）。",
  },
  append: {
    label: "追記",
    // **「二重になる」と書かない。** 実装（store.ts の appendRows）は主キーが
    // 既存の行とぶつかったら拒否する。説明と中身が食い違うと、利用者は
    // 二重を覚悟して選び、実際には止まって理由が分からない。
    desc: "既存の行を残したまま、新しい行を足します。主キーが既存の行とぶつかると止まります。",
  },
  merge: {
    label: "差分マージ",
    desc: "主キーで照合し、一致する行は上書き・無い行は追加します。",
  },
};

/** 選択肢の並び。画面をまたいで同じ順にする。 */
export const WRITE_MODE_ORDER: WriteMode[] = ["replace", "append", "merge"];

/** 実行結果の言い方（「〜しました」に続く形）。画面ごとに言い換えない。 */
export function writeModeLabel(mode: string): string {
  return WRITE_MODES[mode as WriteMode]?.label ?? mode;
}

/** 外から来た文字列が書き込み方かどうか。既定に落とさず弾くために使う。 */
export function isWriteMode(v: string): v is WriteMode {
  return v in WRITE_MODES;
}
