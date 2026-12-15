import * as XLSX from "xlsx";
import type { AttributeType } from "@/lib/ontology/schema";

export type ParsedTable = {
  columns: string[];
  rows: Record<string, unknown>[];
  encoding?: TextEncodingName;
};

export type TextEncodingName = "utf-8" | "shift_jis";

export function decodeText(buf: Buffer): { text: string; encoding: TextEncodingName } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    return { text: buf.subarray(3).toString("utf8"), encoding: "utf-8" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("shift_jis").decode(buf), encoding: "shift_jis" };
  }
}

export type TableColumn = {
  name: string;
  type: AttributeType;
  compatibleTypes: AttributeType[];
};

const isTsv = (f: string) => /\.tsv$/i.test(f);

export const SUPPORTED_EXT = /\.(csv|tsv|xlsx|xls)$/i;

export const SUPPORTED_LABEL = "CSV / TSV / Excel";

export function unsupportedMessage(filename: string): string {
  if (/\.json$/i.test(filename))
    return `JSON は取り込めません。表形式（${SUPPORTED_LABEL}）にしてから取り込んでください。`;
  return `取り込めない形式です（${SUPPORTED_LABEL}）。`;
}

export function parseTable(filename: string, buf: Buffer): ParsedTable {
  const isText = /\.(csv|tsv)$/i.test(filename);
  const decoded = isText ? decodeText(buf) : null;
  const opts: XLSX.ParsingOptions = isText
    ? { type: "string", raw: true, cellDates: false }
    : { type: "buffer", raw: true, cellDates: true };
  if (isTsv(filename)) opts.FS = "\t";
  const wb = XLSX.read(decoded ? decoded.text : buf, opts);
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return { columns: [], rows: [] };

  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    blankrows: false,
  });
  const columns = dedup((aoa[0] ?? []).map((c) => String(c)));
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: "",
    raw: true,
  });
  const rows = isText
    ? rawRows
    : rawRows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row))
          out[k] = v instanceof Date ? fmtDate(v) : v;
        return out;
      });
  return { columns, rows, encoding: decoded?.encoding };
}


function dedup(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const count = seen.get(n) ?? 0;
    seen.set(n, count + 1);
    return count === 0 ? n : `${n}_${count}`;
  });
}

function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const base = `${y}-${m}-${day}`;
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) return base;
  return `${base} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const DATE_LIKE =
  /^(?!0)\d{4}[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])([ T]\d{1,2}:\d{2}(:\d{2})?)?$/;

export function inferColumnType(values: unknown[]): AttributeType {
  const vals = values.map((v) => String(v ?? "").trim()).filter((s) => s !== "");
  if (vals.length === 0) return "string";
  const all = (pred: (s: string) => boolean) => vals.every(pred);

  if (all((s) => /^(true|false)$/i.test(s))) return "boolean";
  if (all((s) => /^-?\d+$/.test(s))) return "number";
  if (all((s) => /^-?\d+(\.\d+)?$/.test(s) && Number.isFinite(Number(s)))) return "number";
  if (all((s) => DATE_LIKE.test(s))) return "date";
  return "string";
}

export function inferCompatibleTypes(values: unknown[]): AttributeType[] {
  const vals = values.map((v) => String(v ?? "").trim()).filter((s) => s !== "");
  const types: AttributeType[] = ["string", "enum"];
  if (vals.length === 0) return [...types, "number", "date", "boolean"];

  const all = (pred: (s: string) => boolean) => vals.every(pred);
  if (all((s) => /^(true|false)$/i.test(s))) types.push("boolean");
  const allInt = all((s) => /^-?\d+$/.test(s));
  const allNum = all((s) => /^-?\d+(\.\d+)?$/.test(s) && Number.isFinite(Number(s)));
  if (allInt || allNum) { types.push("number"); }
  if (all((s) => DATE_LIKE.test(s))) types.push("date");
  return types;
}

export function inferColumns(table: ParsedTable): TableColumn[] {
  return table.columns.map((name) => {
    const colValues = table.rows.map((r) => r[name]);
    return {
      name,
      type: inferColumnType(colValues),
      compatibleTypes: inferCompatibleTypes(colValues),
    };
  });
}
