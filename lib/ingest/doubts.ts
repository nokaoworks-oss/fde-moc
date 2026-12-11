import type { AttributeType } from "@/lib/ontology/schema";
import type { ParsedTable, TableColumn } from "@/lib/ingest/table";

/**
 * 取り込む列の型のうち、**推し量っただけで根拠が弱いもの** を挙げる（純粋関数）。
 *
 * 型は最初の取り込みで決まり、そのままデータセットのスキーマとして確定する。
 * ところが推定は値の見た目から決めているだけで、当たっているように見えて
 * 外れていることがある ―― 実際に `0768-20-1000` を日付として読み込んでいた。
 * 取り込みは一度きりなので、取り違えた型はそのまま残り、後から気づけない。
 *
 * **だから、疑わしいものは人に聞く。** ここは「疑わしい」と言うだけで、
 * 型は決めない（挙げるだけで直さない、の延長）。決めるのは画面に出た人。
 *
 * 挙げる条件はここ 1 か所。画面・API はこれを読むだけにして、
 * 「画面では出るのに保存は通る」という食い違いを作らない。
 */

export type DoubtReason =
  /** 値が 1 つも無い。推定の根拠がゼロ。 */
  | "empty"
  /** 数値と推定したが、先頭が 0 の値がある（数値にすると 0 が落ちる）。 */
  | "leadingZero"
  /** 数値と推定したが、全部が 8 桁で日付（YYYYMMDD）として読める。 */
  | "ymdNumber"
  /** 文字列と推定したが、ほとんどが数値（少数の例外に引きずられている）。 */
  | "mostlyNumber";

export type ColumnDoubt = {
  column: string;
  reason: DoubtReason;
  /** 何が疑わしいか。画面にそのまま出す。 */
  message: string;
  /** どうするとよいか。直し方は示すが、こちらでは直さない。 */
  hint: string;
  /** 判断の材料にする実際の値（最大 3 件）。値は作らない。 */
  examples: string[];
  /** 選べる型。推定した型を含む（互換のない型は出さない）。 */
  choices: AttributeType[];
};

/** 疑わしいとみなす「ほとんど数値」の割合。 */
const MOSTLY = 0.9;
const MAX_EXAMPLES = 3;

const text = (v: unknown) => String(v ?? "").trim();
const isNum = (s: string) => /^-?\d+(\.\d+)?$/.test(s) && Number.isFinite(Number(s));

/** YYYYMMDD として実在する日付か（8 桁・月日の範囲まで見る）。 */
function isYmd(s: string): boolean {
  if (!/^\d{8}$/.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(4, 6));
  const d = Number(s.slice(6, 8));
  if (y < 1900 || y > 2200) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * 列 1 つ分の疑義。無ければ null。
 *
 * 1 列につき 1 つだけ返す。複数挙げても、人が決めるのは型 1 つなので増やす意味がない。
 */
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

/** 表全体の疑義。並びは列の順（人が表を見る順と同じ）。 */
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
