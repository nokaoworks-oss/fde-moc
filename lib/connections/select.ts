export type Row = Record<string, unknown>;

/**
 * 受信した行から、定義で宣言された項目だけを取り出す（純関数）。
 *
 * API の応答には入れ子や、こちらで使わない項目が混ざる。全部受けると
 * 入れ子が JSON 文字列のままセルに入り、**表として読めないものが黙って列になる**。
 * 何を列にするかは受信データに推し量らせず、定義で決める
 * （ファイルの取込で JSON を受け取らないのと同じ理由）。
 *
 * 宣言が空なら、受信したものをそのまま使う（これまでの振る舞い）。
 */
export function selectFields(rows: Row[], fields: readonly string[]): Row[] {
  if (fields.length === 0) return rows;
  const seen = new Set(rows.flatMap((r) => Object.keys(r)));
  const missing = fields.filter((f) => !seen.has(f));
  // 宣言したのに受信データに無い項目は、空欄で埋めずに止める ――
  // 埋めてしまうと、API 側の項目名が変わったことに誰も気づけない
  if (missing.length)
    throw new Error(`受信データに、定義で指定した項目がありません: ${missing.join("、")}`);
  return rows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? ""])));
}
