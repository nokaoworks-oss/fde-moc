import * as XLSX from "xlsx";
import type { ExportDoc } from "@/lib/export/types";
import { cell } from "@/lib/export/types";

const BAD_IN_SHEET_NAME = new Set(["[", "]", ":", "*", "?", "/", "\\"]);

function sheetName(raw: string, used: Set<string>): string {
  const base = ([...raw].map((ch) => (BAD_IN_SHEET_NAME.has(ch) ? " " : ch)).join("").trim() || "シート").slice(0, 28);
  let name = base;
  let n = 2;
  while (used.has(name)) name = `${base}(${n++})`;
  used.add(name);
  return name;
}

const num = (v: unknown) => {
  const n = Number(cell(v).replace(/,/g, ""));
  return Number.isFinite(n) && cell(v).trim() !== "" ? n : null;
};

export function docToXlsx(doc: ExportDoc): Buffer {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();

  for (const t of doc.tables) {
    const head = t.columns.map((c) => c.label);
    const body = t.rows.map((r) =>
      t.columns.map((c) => (c.type === "number" ? (num(r[c.name]) ?? cell(r[c.name])) : cell(r[c.name]))),
    );
    const aoa: unknown[][] = [head, ...body];
    if (t.total) {
      const row = t.columns.map((c, i) =>
        c.name === t.total!.column ? t.total!.value : i === 0 ? "合計" : "",
      );
      aoa.push(row);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = t.columns.map((c, i) => {
      const len = Math.max(
        c.label.length * 2,
        ...body.slice(0, 200).map((r) => cell(r[i]).length),
      );
      return { wch: Math.min(Math.max(len + 2, 8), 40) };
    });
    ws["!freeze"] = { xSplit: 0, ySplit: 1 };
    XLSX.utils.book_append_sheet(wb, ws, sheetName(t.name, used));
  }

  if (doc.tables.length === 0)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["データなし"]]), "空");

  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
