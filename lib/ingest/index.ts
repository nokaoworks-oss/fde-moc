import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import * as XLSX from "xlsx";
import type { PipelineDef } from "@/lib/ontology/schema";

/**
 * 取込層（server 専用）。CSV / Excel を SheetJS で統一的に読み、行配列で返す。
 * バンドラ環境では XLSX.readFile が内部 fs を解決できないため、
 * 自前で fs 読み込み → XLSX.read(buffer) を使う（堅牢）。
 * 構造化データの入口。将来 PDF/画像（非構造化）は別アダプタを追加する。
 */

const SAMPLES_DIR = path.join(process.cwd(), "data", "samples");

export function readSource(
  source: PipelineDef["source"],
): Record<string, unknown>[] {
  const buf = readFileSync(path.join(SAMPLES_DIR, source.file));
  // raw:true で型推測を無効化（日付文字列が Excel シリアル値に化けるのを防ぐ）。
  // 数値への変換は後段の coerce() が属性型に基づいて行う。
  const wb = XLSX.read(buf, { type: "buffer", raw: true, cellDates: false });
  const sheetName =
    source.sheet && wb.SheetNames.includes(source.sheet)
      ? source.sheet
      : wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: true,
  });
}

/** data/samples 内の取込対象ファイル一覧 */
export function listSampleFiles(): string[] {
  try {
    return readdirSync(SAMPLES_DIR)
      .filter((f) => /\.(csv|xlsx|xls)$/i.test(f))
      .sort();
  } catch {
    return [];
  }
}

/** ファイルのシート名・列・先頭数行を検査（マッピングUI／プレビュー用） */
export function inspectFile(
  file: string,
  sheet?: string,
): {
  sheets: string[];
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
} {
  const buf = readFileSync(path.join(SAMPLES_DIR, file));
  const wb = XLSX.read(buf, { type: "buffer", raw: true, cellDates: false });
  const sheetName =
    sheet && wb.SheetNames.includes(sheet) ? sheet : wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    blankrows: false,
  });
  const columns = (aoa[0] ?? []).map((c) => String(c));
  const all = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: "",
    raw: true,
  });
  return { sheets: wb.SheetNames, columns, rows: all.slice(0, 5), rowCount: all.length };
}

/** アップロードされたファイルを data/samples に保存 */
export function saveSampleFile(file: string, data: Buffer): void {
  mkdirSync(SAMPLES_DIR, { recursive: true });
  writeFileSync(path.join(SAMPLES_DIR, path.basename(file)), data);
}
