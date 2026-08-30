import type { ExportDoc, ExportTable } from "@/lib/export/types";
import { cell } from "@/lib/export/types";

/**
 * CSV 生成（純関数）。
 *
 * BOM を必ず付ける。付けないと Excel が UTF-8 と判断せず、開いた瞬間に
 * 日本語が文字化けする ―― 実務で最初に踏む問題なので既定にする。
 */

const BOM = "\uFEFF";

/** RFC4180: ダブルクォート・カンマ・改行を含む値だけ引用する。 */
function esc(v: unknown): string {
  const s = cell(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tableToCsv(t: ExportTable): string {
  const head = t.columns.map((c) => esc(c.label)).join(",");
  const body = t.rows.map((r) => t.columns.map((c) => esc(r[c.name])).join(","));
  return [head, ...body].join("\r\n");
}

/**
 * 文書全体を CSV にする。CSV は 1 ファイル 1 表が本来なので、
 * 表が複数あるときは見出し行と空行で区切って続ける（人が読む前提）。
 * 機械に渡すなら表を 1 つに絞るか Excel を使う。
 */
export function docToCsv(doc: ExportDoc): string {
  if (doc.tables.length === 1) return BOM + tableToCsv(doc.tables[0]);
  const parts = doc.tables.map((t) => `${esc(t.name)}\r\n${tableToCsv(t)}`);
  return BOM + parts.join("\r\n\r\n");
}
