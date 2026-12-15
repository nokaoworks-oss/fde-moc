import {
  appendRows,
  getDatasetMeta,
  keyValues,
  maxNumberSuffix,
  DuplicateKeyError,
} from "@/lib/datasets/store";
import { withTransaction } from "@/lib/ontology/store";

export class TakenError extends Error {
  constructor(readonly column: string) {
    super(`${column} は先に取られました`);
    this.name = "TakenError";
  }
}

export type AppendWithKeyInput = {
  dataset: string;
  row: Record<string, string>;
  key?: { column: string; prefix: string };
  unique?: string[];
};

export type AppendWithKeyResult =
  | { ok: true; key?: string }
  | { ok: false; taken: string }
  | { ok: false; error: string };

const RETRIES = 5;
const MIN_WIDTH = 4;

export async function appendWithKey(
  input: AppendWithKeyInput,
): Promise<AppendWithKeyResult> {
  const meta = await getDatasetMeta(input.dataset);
  if (!meta) return { ok: false, error: `データセット ${input.dataset} がありません` };
  if (meta.pipelineId !== undefined)
    return { ok: false, error: `「${meta.name}」は計算で作られたので書き込めません` };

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
      if (e instanceof DuplicateKeyError && input.key) continue;
      if (e instanceof TakenError) return { ok: false, taken: e.column };
      return { ok: false, error: e instanceof Error ? e.message : "書き込めません" };
    }
  }
  return { ok: false, error: "混み合っています。少し時間をおいてお試しください" };
}
