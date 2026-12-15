const FORBIDDEN = /[\\/:*?"<>|]/;

export function normalize(path: string): string {
  return path
    .split("/")
    .map((seg) => seg.trim())
    .filter((seg) => seg !== "")
    .join("/");
}

export function parentOf(path: string): string {
  const i = normalize(path).lastIndexOf("/");
  return i < 0 ? "" : normalize(path).slice(0, i);
}

export function baseName(path: string): string {
  const n = normalize(path);
  const i = n.lastIndexOf("/");
  return i < 0 ? n : n.slice(i + 1);
}

export function nameProblem(name: string): string | null {
  const t = name.trim();
  if (t === "") return "名前を入力してください。";
  if (FORBIDDEN.test(t)) return '次の文字は名前に使えません: \\ / : * ? " < > |';
  if (t === "." || t === "..") return "その名前は使えません。";
  return null;
}

export function renamedTo(path: string, newName: string): string {
  const parent = parentOf(path);
  const name = newName.trim();
  return parent ? `${parent}/${name}` : name;
}

export function movedTo(path: string, newParent: string): string {
  const parent = normalize(newParent);
  const name = baseName(path);
  return parent ? `${parent}/${name}` : name;
}

export function isWithin(path: string, folder: string): boolean {
  const p = normalize(path);
  const f = normalize(folder);
  return f !== "" && (p === f || p.startsWith(f + "/"));
}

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
  if (t === f) return null;
  if (isWithin(t, f)) return "フォルダを自分の中へは移動できません。";
  if (existing.some((p) => normalize(p) === t))
    return `「${baseName(t)}」は既にあります。別の名前にしてください。`;
  return null;
}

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
