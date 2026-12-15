export type ColumnPair = { column: string; from: string | null };

export type ColumnMatch = {
  pairs: ColumnPair[];
  missing: string[];
  extra: string[];
};

export function normalizeName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

export function matchColumns(target: string[], source: string[]): ColumnMatch {
  const bySource = new Map<string, string>();
  for (const s of source) {
    const k = normalizeName(s);
    if (!bySource.has(k)) bySource.set(k, s);
  }
  const used = new Set<string>();
  const pairs: ColumnPair[] = target.map((column) => {
    const from = bySource.get(normalizeName(column)) ?? null;
    if (from) used.add(from);
    return { column, from };
  });
  return {
    pairs,
    missing: pairs.filter((p) => p.from === null).map((p) => p.column),
    extra: source.filter((s) => !used.has(s)),
  };
}

export function applyOverrides(
  match: ColumnMatch,
  source: string[],
  overrides: Record<string, string>,
): ColumnMatch {
  const known = new Set(source);
  const pairs = match.pairs.map((p) => {
    if (!(p.column in overrides)) return p;
    const v = overrides[p.column];
    return { column: p.column, from: v && known.has(v) ? v : null };
  });
  const used = new Set(pairs.map((p) => p.from).filter((v): v is string => v !== null));
  return {
    pairs,
    missing: pairs.filter((p) => p.from === null).map((p) => p.column),
    extra: source.filter((s) => !used.has(s)),
  };
}

export function applyMapping(
  rows: Record<string, unknown>[],
  pairs: ColumnPair[],
): Record<string, unknown>[] {
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const p of pairs) o[p.column] = p.from === null ? "" : (r[p.from] ?? "");
    return o;
  });
}

export function describeMismatch(match: ColumnMatch): string {
  const parts: string[] = [];
  if (match.missing.length)
    parts.push(`取込ファイルに「${match.missing.join("」「")}」の列がありません`);
  if (match.extra.length)
    parts.push(`使われない列があります: 「${match.extra.join("」「")}」`);
  return parts.join("。");
}

export function unknownColumns(known: string[], rows: Record<string, unknown>[]): string[] {
  const ok = new Set(known);
  const out: string[] = [];
  for (const r of rows)
    for (const k of Object.keys(r))
      if (!k.startsWith("__") && !ok.has(k) && !out.includes(k)) out.push(k);
  return out;
}

export type TypeViolation = {
  column: string;
  expected: string;
  count: number;
  examples: string[];
};

const VIOLATION_EXAMPLES = 3;

function fitsType(value: string, type: string): boolean {
  switch (type) {
    case "number":
      return /^-?\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value));
    case "boolean":
      return /^(true|false)$/i.test(value);
    case "date":
      return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?$/.test(value);
    default:
      return true;
  }
}

export function typeViolations(
  columns: readonly { name: string; type: string }[],
  rows: readonly Record<string, unknown>[],
): TypeViolation[] {
  const out: TypeViolation[] = [];
  for (const c of columns) {
    if (c.type === "string" || c.type === "enum") continue;
    const bad: string[] = [];
    let count = 0;
    for (const r of rows) {
      const v = String(r[c.name] ?? "").trim();
      if (v === "" || fitsType(v, c.type)) continue;
      count++;
      if (bad.length < VIOLATION_EXAMPLES) bad.push(v);
    }
    if (count > 0) out.push({ column: c.name, expected: c.type, count, examples: bad });
  }
  return out;
}

export function describeViolations(v: readonly TypeViolation[]): string {
  const label: Record<string, string> = { number: "数値", date: "日付", boolean: "真偽" };
  return v
    .map(
      (x) =>
        `「${x.column}」は${label[x.expected] ?? x.expected}の列ですが、` +
        `${x.count}件が${label[x.expected] ?? x.expected}として読めません（例: ${x.examples.join("、")}）`,
    )
    .join("。");
}
