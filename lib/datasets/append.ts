import {
  appendRows,
  getDatasetMeta,
  keyValues,
  maxNumberSuffix,
  DuplicateKeyError,
} from "@/lib/datasets/store";
import { withTransaction } from "@/lib/ontology/store";

/**
 * 「番号を採番して、同じ値を 2 人に渡さずに、1 行足す」（server 専用）。
 *
 * 受付番号つきの申請・予約の枠取りは、**判定と書き込みが同じトランザクションの中**で
 * ないと成立しない。分けると、同時に押した 2 人が両方「空いている」と見てから
 * 両方書き込む。トランザクションは DB を掴んでいるプロセスの中でしか張れないので、
 * この処理は基盤側に置く ―― 外のサービスからは API 1 本として呼ぶ。
 *
 * ここに業務の言葉（受付・予約・アンケート）は入れない。基盤が受け持つのは
 * 「採番」「重複を許さない列」という**データの性質**だけで、何に使うかは呼ぶ側が決める。
 */

/** 先に取られていた（予約の枠など）。どの列で起きたかを持たせる。 */
export class TakenError extends Error {
  constructor(readonly column: string) {
    super(`${column} は先に取られました`);
    this.name = "TakenError";
  }
}

export type AppendWithKeyInput = {
  dataset: string;
  /** 書き込む値（列名 → 値）。 */
  row: Record<string, string>;
  /**
   * 採番する列。`<prefix><連番>` を作って row に足す。
   * 省略すると採番せず、row のまま書く。
   */
  key?: { column: string; prefix: string };
  /** 同じ値を 2 人に渡さない列。 */
  unique?: string[];
};

export type AppendWithKeyResult =
  | { ok: true; key?: string }
  | { ok: false; taken: string }
  | { ok: false; error: string };

/** 採番は 5 回まで試す。別の人が同じ番号を取ったときに譲るため。 */
const RETRIES = 5;
/** 連番の最小桁数（R0001 のように読める長さにする）。 */
const MIN_WIDTH = 4;

export async function appendWithKey(
  input: AppendWithKeyInput,
): Promise<AppendWithKeyResult> {
  const meta = await getDatasetMeta(input.dataset);
  if (!meta) return { ok: false, error: `データセット ${input.dataset} がありません` };
  if (meta.pipelineId !== undefined)
    return { ok: false, error: `「${meta.name}」は計算で作られたので書き込めません` };

  // 取込先に無い列を書こうとしている＝呼ぶ側の定義とデータセットがずれている。
  // 黙って落とすと、一部だけが記録されて誰も気づけない
  const known = new Set(meta.columns.map((c) => c.name));
  const want = [...Object.keys(input.row), ...(input.key ? [input.key.column] : [])];
  const missing = [...new Set(want)].filter((n) => !known.has(n));
  if (missing.length)
    return { ok: false, error: `「${meta.name}」に列がありません: ${missing.join("、")}` };

  const unique = input.unique ?? [];
  for (const col of unique)
    if (!known.has(col))
      return { ok: false, error: `「${meta.name}」に列がありません: ${col}` };

  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    let key: string | undefined;
    if (input.key) {
      const found = await maxNumberSuffix(input.dataset, input.key.column, input.key.prefix);
      const width = Math.max(found?.width ?? 0, MIN_WIDTH);
      const n = (found?.max ?? 0) + 1 + attempt;
      key = `${input.key.prefix}${String(n).padStart(width, "0")}`;
    }
    try {
      await withTransaction(async () => {
        for (const col of unique) {
          const v = String(input.row[col] ?? "").trim();
          if (!v) continue;
          if ((await keyValues(input.dataset, col)).has(v)) throw new TakenError(col);
        }
        const row = input.key && key ? { ...input.row, [input.key.column]: key } : input.row;
        await appendRows(input.dataset, [row]);
      });
      return key ? { ok: true, key } : { ok: true };
    } catch (e) {
      // 別の人が同じ番号を取った。採番し直して譲る
      if (e instanceof DuplicateKeyError && input.key) continue;
      if (e instanceof TakenError) return { ok: false, taken: e.column };
      return { ok: false, error: e instanceof Error ? e.message : "書き込めません" };
    }
  }
  return { ok: false, error: "混み合っています。少し時間をおいてお試しください" };
}
