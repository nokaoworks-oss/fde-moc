import type { AttributeType } from "@/lib/ontology/schema";
import type { ParsedTable, TableColumn } from "@/lib/ingest/table";

export type DoubtReason =
  | "empty"
  | "leadingZero"
  | "ymdNumber"
  | "mostlyNumber";

export type ColumnDoubt = {
  column: string;
  reason: DoubtReason;
  message: string;
  hint: string;
  examples: string[];
  choices: AttributeType[];
};

const MOSTLY = 0.9;
const MAX_EXAMPLES = 3;

const text = (v: unknown) => String(v ?? "").trim();
const isNum = (s: string) => /^-?\d+(\.\d+)?$/.test(s) && Number.isFinite(Number(s));

function isYmd(s: string): boolean {
  if (!/^\d{8}$/.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(4, 6));
  const d = Number(s.slice(6, 8));
  if (y < 1900 || y > 2200) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function columnDoubt(col: TableColumn, values: readonly unknown[]): ColumnDoubt | null {
  const vals = values.map(text).filter((s) => s !== "");
  const of = (
    reason: DoubtReason,
    message: string,
    hint: string,
    examples: string[],
  ): ColumnDoubt => ({
    column: col.name,
    reason,
    message,
    hint,
    examples,
    choices: col.compatibleTypes,
  });

  if (vals.length === 0)
    return of(
      "empty",
      "値が 1 つも入っていないので、型を決める根拠がありません。",
      "この列に今後どんな値が入るかで選んでください。分からなければ文字列が安全です（あとからパイプラインの型変換で変えられます）。",
      [],
    );

  if (col.type === "number") {
    const zeros = vals.filter((s) => /^-?0\d/.test(s));
    if (zeros.length > 0)
      return of(
        "leadingZero",
        `先頭が 0 の値が ${zeros.length} 件あります。数値にすると 0 が落ちます（007 → 7）。`,
        "整理番号・郵便番号・コードなら文字列を選んでください。数値にすると桁が変わり、元のファイルと突き合わせられなくなります。",
        zeros.slice(0, MAX_EXAMPLES),
      );
    if (vals.every(isYmd))
      return of(
        "ymdNumber",
        "全部が 8 桁の数字で、日付（YYYYMMDD）として読めます。",
        "数値のままだと期間では絞れません。日付として扱うなら、文字列で取り込んでからパイプラインで区切りを入れ（テキスト関数）、型変換してください。この形のままでは日付型にできません。",
        vals.slice(0, MAX_EXAMPLES),
      );
  }

  if (col.type === "string") {
    const bad = vals.filter((s) => !isNum(s));
    const ratio = (vals.length - bad.length) / vals.length;
    if (bad.length > 0 && ratio >= MOSTLY)
      return of(
        "mostlyNumber",
        `${Math.round(ratio * 100)}% が数値ですが、数値として読めない値が ${bad.length} 件あるので文字列にしました。`,
        `文字列のままだと大小比較が文字列になります（「9000」が「60000」より大きい）。数として扱う列なら、元のファイルの ${bad.length} 件を直してから取り込み直してください。`,
        bad.slice(0, MAX_EXAMPLES),
      );
  }

  return null;
}

export function tableDoubts(
  table: Pick<ParsedTable, "rows">,
  columns: readonly TableColumn[],
): ColumnDoubt[] {
  const out: ColumnDoubt[] = [];
  for (const col of columns) {
    const d = columnDoubt(
      col,
      table.rows.map((r) => r[col.name]),
    );
    if (d) out.push(d);
  }
  return out;
}
