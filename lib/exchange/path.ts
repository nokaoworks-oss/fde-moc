import path from "path";

/**
 * ファイル連携の置き場を決める。**ここが関門。**
 *
 * 連携先のフォルダは接続定義（`defs/connections/*.json`）に書かれる。
 * 定義は **その作業空間の利用者が画面から編集できる** ので、
 * 書かれた文字列をそのままパスとして使うと、サーバ上の任意のファイルを
 * 読み書きできてしまう（`../../../etc/passwd`、他の作業空間の defs など）。
 *
 * よって定義が決めてよいのは **交換用の根より下の相対位置だけ**。
 * 根そのものは環境変数と作業空間で決まり、利用者は触れない。
 * 秘匿値の `valueFrom` に前置きを付けるのと同じ理由 ――
 * **入ってよい範囲を、入る側が書き換えられてはいけない。**
 */

/** 根の下の相対位置として使える文字列か。 */
export function resolveExchangePath(root: string, sub: string): string {
  if (sub.length === 0) throw new Error("連携フォルダが指定されていません");
  // Windows の区切り・ドライブ指定・UNC を先に弾く（path.resolve が吸収してしまう前に）
  if (/^[a-zA-Z]:/.test(sub) || sub.startsWith("\\\\") || sub.startsWith("//")) {
    throw new Error(`連携フォルダに絶対パスは使えません: ${sub}`);
  }
  if (path.isAbsolute(sub)) {
    throw new Error(`連携フォルダに絶対パスは使えません: ${sub}`);
  }
  const abs = path.resolve(root, sub);
  // 根そのものは許す（根の直下に置く運用）
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error(`連携フォルダが交換用の場所の外を指しています: ${sub}`);
  }
  return abs;
}

/**
 * 取り込む対象のファイル名か。
 *
 * 表形式だけを受け取る（基盤の約束。JSON は入れ子を推し量ることになるので受けない）。
 * 隠しファイルと、取り込み済みの置き場は除く。
 */
const TABLE_EXT = /\.(csv|tsv|xlsx|xls)$/i;

export function isPickupTarget(name: string): boolean {
  if (name.startsWith(".")) return false;
  return TABLE_EXT.test(name);
}

/** 取り込み済みを退避する先。**消さずに移す** ―― 消すと取り込み結果を確かめられない。 */
export const PROCESSED_DIR = "_processed";

/**
 * 退避後の名前。元の名前を残したまま、時刻を足して衝突を避ける。
 * 同じ名前のファイルが毎日届く運用（`export.csv`）で上書きしないため。
 */
export function processedName(name: string, at: Date): string {
  const stamp = at.toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  const ext = path.extname(name);
  return `${path.basename(name, ext)}-${stamp}${ext}`;
}
