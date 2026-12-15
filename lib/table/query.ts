import { compare, cmp, kindOfType } from "@/lib/ontology/filter";
import { bucketSeries, planBuckets } from "@/lib/ontology/list-buckets";
import { TOP_VALUES, type ColumnStats } from "@/lib/ontology/list-stats";
import {
  BLANK,
  parseInValues,
  type ColumnDef,
  type ListFilter,
  type ListQuery,
} from "@/lib/ontology/list-query";

type Cell = (row: Record<string, unknown>, column: string) => unknown;

const text = (v: unknown) => (v === undefined || v === null ? "" : String(v));

function matches(
  f: ListFilter,
  row: Record<string, unknown>,
  col: ColumnDef | undefined,
  cell: Cell,
): boolean {
  const raw = cell(row, f.attribute);
  if (f.op === "in") {
    const vs = parseInValues(f.value);
    return vs ? vs.includes(text(raw).trim()) : true;
  }
  return compare(f.op, raw, f.value, kindOfType(col?.type));
}

export function applyListQuery<R extends Record<string, unknown>>(
  rows: readonly R[],
  columns: readonly ColumnDef[],
  query: ListQuery,
  cell: Cell = (r, c) => r[c],
): R[] {
  const byName = new Map(columns.map((c) => [c.name, c]));
  let out = rows.filter((r) => query.filters.every((f) => matches(f, r, byName.get(f.attribute), cell)));
  const sort = query.sort;
  if (sort) {
    const kind = kindOfType(byName.get(sort.attribute)?.type);
    const sign = sort.dir === "asc" ? 1 : -1;
    out = [...out].sort((a, b) => {
      const x = text(cell(a, sort.attribute)).trim();
      const y = text(cell(b, sort.attribute)).trim();
      if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1;
      return sign * cmp(x, y, kind);
    });
  }
  return out;
}

export function columnValues<R extends Record<string, unknown>>(
  rows: readonly R[],
  columns: readonly ColumnDef[],
  attribute: string,
  others: ListFilter[],
  search: string,
  cell: Cell = (r, c) => r[c],
  limit = 200,
): { values: { value: string; count: number }[]; truncated: boolean } {
  const scoped = applyListQuery(rows, columns, { filters: others }, cell);
  const counts = new Map<string, number>();
  const q = search.trim();
  for (const r of scoped) {
    const v = text(cell(r, attribute)).trim();
    if (q && !v.includes(q)) continue;
    const key = v === "" ? BLANK : v;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const all = [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "ja"));
  return { values: all.slice(0, limit), truncated: all.length > limit };
}

export function localColumnStats<R extends Record<string, unknown>>(
  rows: readonly R[],
  column: ColumnDef,
  cell: Cell = (r, c) => r[c],
): ColumnStats {
  const vals = rows.map((r) => text(cell(r, column.name)).trim());
  const filled = vals.filter((v) => v !== "");
  const out: ColumnStats = {
    n: rows.length,
    filled: filled.length,
    kinds: new Set(filled).size,
  };
  if (column.type === "number") {
    const nums = filled
      .map((v) => Number(v.replace(/,/g, "")))
      .filter((v) => Number.isFinite(v))
      .sort((a, b) => a - b);
    out.readable = nums.length;
    if (nums.length > 0) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const mid = nums.length >> 1;
      out.sum = sum;
      out.avg = sum / nums.length;
      out.median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
      out.min = nums[0];
      out.max = nums[nums.length - 1];
      const plan = planBuckets(out.min, out.max, nums.every((v) => v === Math.floor(v)));
      const counts = new Map<number, number>();
      for (const v of nums) {
        const b = Math.min(Math.floor((v - plan.min) / plan.step), plan.n - 1);
        counts.set(b, (counts.get(b) ?? 0) + 1);
      }
      out.chart = { kind: "column", data: bucketSeries(plan, counts) };
    }
    return out;
  }
  const byValue = new Map<string, number>();
  for (const v of filled) byValue.set(v, (byValue.get(v) ?? 0) + 1);
  out.top = [...byValue.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, TOP_VALUES)
    .map(([value, count]) => ({ value, count }));
  if (column.type === "date") {
    const sorted = [...filled].sort();
    out.min = sorted[0];
    out.max = sorted[sorted.length - 1];
    const decades = new Map<string, number>();
    for (const v of filled)
      if (/^[0-9]{4}/.test(v)) {
        const k = `${v.slice(0, 3)}0年代`;
        decades.set(k, (decades.get(k) ?? 0) + 1);
      }
    out.chart = {
      kind: "column",
      data: [...decades.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, value]) => ({ key, value })).slice(-12),
    };
  } else {
    out.chart = { kind: "bar", data: out.top.map((t) => ({ key: t.value, value: t.count })) };
  }
  return out;
}
