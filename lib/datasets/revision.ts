/**
 * 「読んだときの姿」を表す短い印（純粋関数）。
 *
 * 2 人が同じ伝票を呼び出して、それぞれ直して保存すると、あとに保存したほうが
 * 黙って勝つ。先に保存した人の訂正は、記録も警告も残さず消える。
 * これを防ぐために、画面は **読んだときの印** を書き込みに添える。
 * 保存の直前にサーバがもう一度読んで印を作り、違っていたら書き込みを止める。
 *
 * 行に版数の列を足さない（属性を物理カラムにしない、という土台の約束を崩さない）。
 * 内容そのものから作るので、どの経路で読んだ行でも同じ印になる。
 *
 * 画面（client）とストア（server）の両方から使う。同じ関数を使うことが唯一の担保
 * ―― 別々に実装すると、いつのまにか噛み合わなくなって全部の保存が弾かれる。
 */

/** 値・行の区切り。詰めて連結すると ["ab","c"] と ["a","bc"] が同じ印になる。 */
const FIELD_SEP = String.fromCharCode(1);
const ROW_SEP = String.fromCharCode(2);

/** FNV-1a（32bit）。暗号用途ではない ―― 「同じ内容か」を短く言うためだけに使う。 */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** 行が無いとき（新規・削除済み）の印。空文字と区別できるよう明示する。 */
export const EMPTY_REVISION = "0:00000000";

/**
 * 行の集まりから印を作る。
 * - 見る列は呼び出し側が渡す（`__rowid` のような付随情報を混ぜない）。
 * - 行の並びには依存しない（DB は順序を約束しない）。
 * - 件数も混ぜる（内容が同じで件数だけ違う場合を取り違えない）。
 */
export function revisionOf(rows: Record<string, unknown>[], columns: string[]): string {
  const lines = rows
    .map((r) => columns.map((c) => String(r[c] ?? "")).join(FIELD_SEP))
    .sort();
  return `${rows.length}:${fnv1a(lines.join(ROW_SEP))}`;
}
