export type Row = Record<string, unknown>;

export function selectFields(rows: Row[], fields: readonly string[]): Row[] {
  if (fields.length === 0) return rows;
  const seen = new Set(rows.flatMap((r) => Object.keys(r)));
  const missing = fields.filter((f) => !seen.has(f));
  if (missing.length)
    throw new Error(`受信データに、定義で指定した項目がありません: ${missing.join("、")}`);
  return rows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? ""])));
}
