/**
 * フォルダのパス操作（純関数）。
 *
 * データセットとリポジトリで **同じ規則**にするために 1 か所に置く。
 * 片方だけ「名前に / を許す」「自分の中へ移動できる」といった違いが出ると、
 * 同じ画面の操作なのに結果が違う、という一番たちの悪いずれ方をする。
 *
 * 規則は Windows のエクスプローラーに合わせてある ――
 * 使う人が既に知っている約束に乗るほうが、説明が要らない。
 */

/** 名前に使えない文字（エクスプローラーと同じ）。 */
const FORBIDDEN = /[\\/:*?"<>|]/;

/** パスを整える（前後の空白・連続スラッシュ・前後スラッシュを畳む）。 */
export function normalize(path: string): string {
  return path
    .split("/")
    .map((seg) => seg.trim())
    .filter((seg) => seg !== "")
    .join("/");
}

/** 1 つ上のフォルダ（最上位なら空）。 */
export function parentOf(path: string): string {
  const i = normalize(path).lastIndexOf("/");
  return i < 0 ? "" : normalize(path).slice(0, i);
}

/** 末尾の名前。 */
export function baseName(path: string): string {
  const n = normalize(path);
  const i = n.lastIndexOf("/");
  return i < 0 ? n : n.slice(i + 1);
}

/** 名前そのものが使えるか。使えないときは理由を返す。 */
export function nameProblem(name: string): string | null {
  const t = name.trim();
  if (t === "") return "名前を入力してください。";
  if (FORBIDDEN.test(t)) return '次の文字は名前に使えません: \\ / : * ? " < > |';
  if (t === "." || t === "..") return "その名前は使えません。";
  return null;
}

/** 名前を変えた後のパス（親は変わらない）。 */
export function renamedTo(path: string, newName: string): string {
  const parent = parentOf(path);
  const name = newName.trim();
  return parent ? `${parent}/${name}` : name;
}

/** 別の親へ移した後のパス（名前は変わらない）。 */
export function movedTo(path: string, newParent: string): string {
  const parent = normalize(newParent);
  const name = baseName(path);
  return parent ? `${parent}/${name}` : name;
}

/** `path` が `folder` そのもの、またはその配下か。 */
export function isWithin(path: string, folder: string): boolean {
  const p = normalize(path);
  const f = normalize(folder);
  return f !== "" && (p === f || p.startsWith(f + "/"));
}

/**
 * 付け替えを断る理由（無ければ null）。
 *
 * エクスプローラーが断るのと同じ場面だけ断る。
 * 黙って何もしないのではなく理由を返すのは、
 * 「ドラッグしたのに動かない」を利用者に考えさせないため。
 */
export function repathProblem(
  from: string,
  to: string,
  existing: readonly string[],
): string | null {
  const f = normalize(from);
  const t = normalize(to);
  if (f === "") return "移動元のフォルダがありません。";
  const bad = nameProblem(baseName(t));
  if (bad) return bad;
  if (t === f) return null; // 変化なし。呼び出し側が何もしなければよい
  // 自分の中へは入れられない（入れたら辿れなくなる）
  if (isWithin(t, f)) return "フォルダを自分の中へは移動できません。";
  if (existing.some((p) => normalize(p) === t))
    return `「${baseName(t)}」は既にあります。別の名前にしてください。`;
  return null;
}

/**
 * `from` とその配下を `to` 基準に読み替える表。
 *
 * 名前の変更も移動も、やることは同じ「先頭の付け替え」なので 1 つにしてある
 * （別々に書くと、片方だけ配下を連れていかない、といった取りこぼしが出る）。
 */
export function repathMap(
  paths: readonly string[],
  from: string,
  to: string,
): Map<string, string> {
  const f = normalize(from);
  const t = normalize(to);
  const out = new Map<string, string>();
  if (f === "" || t === "" || f === t) return out;
  for (const raw of paths) {
    const p = normalize(raw);
    if (p === f) out.set(raw, t);
    else if (p.startsWith(f + "/")) out.set(raw, t + p.slice(f.length));
  }
  return out;
}
