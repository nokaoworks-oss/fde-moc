import * as XLSX from "xlsx";
import type { AttributeType } from "@/lib/ontology/schema";

/**
 * 汎用テーブル取込（server専用）。CSV / TSV / Excel を統一的に読み、
 * 「列 × 行」と、値から推定した各列の型を返す。オントロジー型には依存しない
 * 独立のデータビューア用（＝何を取り込んだかを確認する）。
 * バンドラ環境では XLSX.readFile が fs を解決できないため XLSX.read(buffer) を使う。
 *
 * **取り込めるのは表形式だけ。JSON は受け取らない。**
 * JSON は入れ子も型の混在も自由なので、「どれが列か」をこちらが推し量ることになる。
 * 推し量った結果は当たっているように見えて、入れ子が潰れていても気づけない
 * （値が `[object Object]` になっているのに、行数と列名は揃っている）。
 * 表計算で開ける形にしてもらえば、何が列で何が行かは人が決めたとおりになる。
 */

export type ParsedTable = {
  columns: string[];
  rows: Record<string, unknown>[];
  /** テキストを読むのに使った文字コード。推定した結果は画面に出す（黙って決めない）。 */
  encoding?: TextEncodingName;
};

export type TextEncodingName = "utf-8" | "shift_jis";

/**
 * テキストの文字コードを決めてから読む。
 *
 * 会計ソフト（円簿会計）をはじめ、日本語Windows の書き出しは今も Shift_JIS が多い。
 * UTF-8 決め打ちで読むと **列名も値も全部が文字化けしたまま、エラーも出さずに
 * 取り込まれる**（実際にそうなっていた）。
 *
 * 判定は「UTF-8 として厳密に読めるか」だけ。UTF-8 は不正なバイト並びを許さないので、
 * 読めなければ Shift_JIS(CP932) とみなす。この 2 択なら誤判定しにくい。
 */
export function decodeText(buf: Buffer): { text: string; encoding: TextEncodingName } {
  // BOM 付きは UTF-8 で確定（BOM は捨てる）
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

/** 対応拡張子かどうか（アップロード検証と共用） */
export const SUPPORTED_EXT = /\.(csv|tsv|xlsx|xls)$/i;

/** 画面と説明文で同じ並びを使う（表記がずれると、どれが正しいのか分からなくなる）。 */
export const SUPPORTED_LABEL = "CSV / TSV / Excel";

/**
 * 受け取れないファイルを断る文言。
 *
 * 「対応外です」だけでは、何に直せばよいかが分からない。
 * とくに JSON は以前は取り込めたので、理由と直し方まで書く。
 */
export function unsupportedMessage(filename: string): string {
  if (/\.json$/i.test(filename))
    return `JSON は取り込めません。表形式（${SUPPORTED_LABEL}）にしてから取り込んでください。`;
  return `取り込めない形式です（${SUPPORTED_LABEL}）。`;
}

/** ファイル名と中身から「列・行」を取り出す。 */
export function parseTable(filename: string, buf: Buffer): ParsedTable {
  // CSV/TSV/Excel は SheetJS で統一処理。TSV はタブ区切りを明示。
  // raw:true で数値書式の自動適用を無効化。型推定は inferColumnType で行う。
  // Excel は cellDates:true で日付セルを Date オブジェクトとして取得し、fmtDate で文字列化する。
  // CSV/TSV は文字コードを判定してからデコードする（日本語の書き出しは Shift_JIS が多い）。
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


/** SheetJS の sheet_to_json と同じルールで重複列名をリネーム（_1, _2, ...） */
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

/**
 * 日付に見える値。**終端まで見て、月日の範囲も確かめる。**
 *
 * 以前は終端アンカーが無く、月日の範囲も見ていなかったので、電話番号
 * `0768-20-1000` が日付と判定されていた（`0768` を年、`20` を月、`10` を日と読み、
 * 余った `00` を捨てていた）。取込は一度きりなので、列の型を取り違えると
 * そのまま保存され、後から気づけない。先頭 0 の年も日付として扱わない。
 */
const DATE_LIKE =
  /^(?!0)\d{4}[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])([ T]\d{1,2}:\d{2}(:\d{2})?)?$/;

/** 1列の値から型を推定（空値は無視。全空なら string）。 */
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

/** 1列の値から選択可能な型の一覧を返す。 */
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

/** テーブル構造（列名＋推定型＋互換型）を決定する。 */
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
