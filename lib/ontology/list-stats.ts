import type { Condition, SqlFragment } from "@/lib/ontology/filter";
import { bucketSeries, planBuckets } from "@/lib/ontology/list-buckets";
import type { ListFilter } from "@/lib/ontology/list-query";
import {
  columnValuesSql,
  dateDecadesSql,
  numericBucketsSql,
  statsSql,
  topValuesSql,
  type ListSource,
} from "@/lib/ontology/list-sql";

type Required = readonly (readonly Condition[])[] | undefined;
type Exec = (f: SqlFragment) => Promise<Record<string, unknown>[]>;

export type ColumnStats = {
  n: number;
  filled: number;
  kinds: number;
  readable?: number;
  sum?: number;
  avg?: number;
  median?: number;
  min?: number | string;
  max?: number | string;
  top?: { value: string; count: number }[];
  chart?: { kind: "column" | "bar"; data: { key: string; value: number }[] };
};

export const TOP_VALUES = 10;

export async function columnStats(
  exec: Exec,
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
): Promise<ColumnStats | null> {
  const attr = src.columns.find((x) => x.name === attribute);
  if (!attr) return null;
  const r = (await exec(statsSql(src, attribute, filters, required)))[0] ?? {};
  const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
  const out: ColumnStats = {
    n: Number(r.n ?? 0),
    filled: Number(r.filled ?? 0),
    kinds: Number(r.kinds ?? 0),
  };
  if (attr.type === "number") {
    out.readable = Number(r.readable ?? 0);
    out.sum = num(r.sum);
    out.avg = num(r.avg);
    out.median = num(r.median);
    out.min = num(r.min);
    out.max = num(r.max);
    if (out.min !== undefined && out.max !== undefined) {
      const plan = planBuckets(out.min, out.max, r.all_int !== false);
      const counts = new Map(
        (await exec(numericBucketsSql(src, attribute, filters, required, plan))).map(
          (b) => [Number(b.b), Number(b.v)] as const,
        ),
      );
      out.chart = { kind: "column", data: bucketSeries(plan, counts) };
    }
  } else {
    if (attr.type === "date") {
      out.min = r.min === null || r.min === undefined ? undefined : String(r.min);
      out.max = r.max === null || r.max === undefined ? undefined : String(r.max);
    }
    out.top = (await exec(topValuesSql(src, attribute, filters, required, TOP_VALUES))).map((t) => ({
      value: String(t.k),
      count: Number(t.v),
    }));
    if (attr.type === "date") {
      const decades = (await exec(dateDecadesSql(src, attribute, filters, required))).map((d) => ({
        key: String(d.k),
        value: Number(d.v),
      }));
      out.chart = { kind: "column", data: decades.slice(-12) };
    } else {
      out.chart = { kind: "bar", data: out.top.map((t) => ({ key: t.value, value: t.count })) };
    }
  }
  return out;
}

export const COLUMN_VALUES_LIMIT = 200;

export type ColumnValues = {
  values: { value: string; count: number }[];
  truncated: boolean;
};

export async function columnValues(
  exec: Exec,
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  search: string,
  required: Required,
): Promise<ColumnValues | null> {
  const attr = src.columns.find((x) => x.name === attribute);
  if (!attr) return null;
  const others = filters.filter((f) => !(f.attribute === attribute && f.op === "in"));
  const raw = (
    await exec(columnValuesSql(src, attribute, others, required, search, COLUMN_VALUES_LIMIT))
  ).map((r) => ({ value: String(r.k ?? ""), count: Number(r.v) }));
  const truncated = raw.length > COLUMN_VALUES_LIMIT;
  const values = raw.slice(0, COLUMN_VALUES_LIMIT);
  const collator = new Intl.Collator("ja");
  const asNum = (v: string) => Number(v.replace(/,/g, ""));
  const numeric = attr.type === "number";
  values.sort((x, y) => {
    if ((x.value === "") !== (y.value === "")) return x.value === "" ? 1 : -1;
    if (numeric) {
      const nx = asNum(x.value);
      const ny = asNum(y.value);
      if (Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
      if (Number.isFinite(nx) !== Number.isFinite(ny)) return Number.isFinite(nx) ? -1 : 1;
    }
    return collator.compare(x.value, y.value);
  });
  return { values, truncated };
}
