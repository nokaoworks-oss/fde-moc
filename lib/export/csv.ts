import type { ExportDoc, ExportTable } from "@/lib/export/types";
import { cell } from "@/lib/export/types";

const BOM = "\uFEFF";

function esc(v: unknown): string {
  const s = cell(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tableToCsv(t: ExportTable): string {
  const head = t.columns.map((c) => esc(c.label)).join(",");
  const body = t.rows.map((r) => t.columns.map((c) => esc(r[c.name])).join(","));
  return [head, ...body].join("\r\n");
}

export function docToCsv(doc: ExportDoc): string {
  if (doc.tables.length === 1) return BOM + tableToCsv(doc.tables[0]);
  const parts = doc.tables.map((t) => `${esc(t.name)}\r\n${tableToCsv(t)}`);
  return BOM + parts.join("\r\n\r\n");
}
