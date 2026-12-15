import path from "path";

export function resolveExchangePath(root: string, sub: string): string {
  if (sub.length === 0) throw new Error("連携フォルダが指定されていません");
  if (/^[a-zA-Z]:/.test(sub) || sub.startsWith("\\\\") || sub.startsWith("//")) {
    throw new Error(`連携フォルダに絶対パスは使えません: ${sub}`);
  }
  if (path.isAbsolute(sub)) {
    throw new Error(`連携フォルダに絶対パスは使えません: ${sub}`);
  }
  const abs = path.resolve(root, sub);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error(`連携フォルダが交換用の場所の外を指しています: ${sub}`);
  }
  return abs;
}

const TABLE_EXT = /\.(csv|tsv|xlsx|xls)$/i;

export function isPickupTarget(name: string): boolean {
  if (name.startsWith(".")) return false;
  return TABLE_EXT.test(name);
}

export const PROCESSED_DIR = "_processed";

export function processedName(name: string, at: Date): string {
  const stamp = at.toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  const ext = path.extname(name);
  return `${path.basename(name, ext)}-${stamp}${ext}`;
}
