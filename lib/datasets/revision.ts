const FIELD_SEP = String.fromCharCode(1);
const ROW_SEP = String.fromCharCode(2);

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export const EMPTY_REVISION = "0:00000000";

export function revisionOf(rows: Record<string, unknown>[], columns: string[]): string {
  const lines = rows
    .map((r) => columns.map((c) => String(r[c] ?? "")).join(FIELD_SEP))
    .sort();
  return `${rows.length}:${fnv1a(lines.join(ROW_SEP))}`;
}
