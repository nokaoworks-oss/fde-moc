import { z } from "zod";
import type { AttributeDef, AttributeType } from "@/lib/ontology/schema";
import type { CompareOp } from "@/lib/ontology/filter";

export type ColumnDef = Pick<AttributeDef, "name" | "label" | "type" | "options">;

export type ListOp = Extract<
  CompareOp,
  "contains" | "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "empty" | "notEmpty"
>
  | "in";

export const OP_LABELS: Record<ListOp, string> = {
  contains: "を含む",
  eq: "と一致",
  ne: "と一致しない",
  gt: "より大きい",
  gte: "以上",
  lt: "より小さい",
  lte: "以下",
  empty: "が空",
  notEmpty: "が空でない",
  in: "のいずれか",
};

const NUMBER_OPS: ListOp[] = ["eq", "ne", "gt", "gte", "lt", "lte", "empty", "notEmpty"];
const TEXT_OPS: ListOp[] = ["contains", "eq", "ne", "empty", "notEmpty"];

export function opsFor(type: AttributeType): ListOp[] {
  return type === "number" ? NUMBER_OPS : TEXT_OPS;
}

export const needsValue = (op: ListOp) => op !== "empty" && op !== "notEmpty";

export function valueChoices(a: ColumnDef): { value: string; label: string }[] | undefined {
  if (a.type === "boolean")
    return [
      { value: "true", label: "はい" },
      { value: "false", label: "いいえ" },
    ];
  if (a.type === "enum" && a.options?.length)
    return a.options.map((o) => ({ value: o, label: o }));
  return undefined;
}

export type ListFilter = { attribute: string; op: ListOp; value: string };

export const BLANK = "";

export function parseInValues(value: string): string[] | undefined {
  try {
    const v: unknown = JSON.parse(value);
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined;
  } catch {
    return undefined;
  }
}

export const inFilter = (attribute: string, values: readonly string[]): ListFilter => ({
  attribute,
  op: "in",
  value: JSON.stringify(values),
});

export function inValuesOf(q: ListQuery, attribute: string): string[] | undefined {
  const f = q.filters.find((x) => x.attribute === attribute && x.op === "in");
  return f ? parseInValues(f.value) : undefined;
}
export type ListSort = { attribute: string; dir: "asc" | "desc" };
export type ListQuery = {
  sort?: ListSort;
  filters: ListFilter[];
  stat?: string;
};

export const EMPTY_QUERY: ListQuery = { filters: [] };

export const STATS_ANCHOR = "stats";

export const hasListQuery = (q: ListQuery) => Boolean(q.sort) || q.filters.length > 0;

const rawParams = z.object({
  sort: z.string().optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  f: z.union([z.string(), z.array(z.string())]).optional(),
  stat: z.string().optional(),
});

const OPS = new Set<string>(Object.keys(OP_LABELS));

export function parseListQuery(
  raw: unknown,
  def: { attributes: readonly ColumnDef[] },
): { query: ListQuery; problems: string[] } {
  const problems: string[] = [];
  const parsed = rawParams.safeParse(raw ?? {});
  if (!parsed.success) return { query: EMPTY_QUERY, problems: ["並び替え・絞り込みの指定を読めませんでした"] };
  const p = parsed.data;
  const attrs = new Map(def.attributes.map((a) => [a.name, a]));
  const query: ListQuery = { filters: [] };

  if (p.sort) {
    if (attrs.has(p.sort)) query.sort = { attribute: p.sort, dir: p.dir ?? "asc" };
    else problems.push(`並び替えの列「${p.sort}」は見つかりません`);
  }
  if (p.stat) {
    if (attrs.has(p.stat)) query.stat = p.stat;
    else problems.push(`統計値の列「${p.stat}」は見つかりません`);
  }
  const fs = p.f === undefined ? [] : Array.isArray(p.f) ? p.f : [p.f];
  for (const token of fs) {
    const i = token.indexOf(":");
    const j = i < 0 ? -1 : token.indexOf(":", i + 1);
    const attribute = i < 0 ? token : token.slice(0, i);
    const op = j < 0 ? "" : token.slice(i + 1, j);
    const value = j < 0 ? "" : token.slice(j + 1);
    const a = attrs.get(attribute);
    if (!a || !OPS.has(op) || (op !== "in" && !opsFor(a.type).includes(op as ListOp))) {
      problems.push(`絞り込み「${token}」は読めませんでした（列か条件が見つかりません）`);
      continue;
    }
    if (op === "in") {
      const vs = parseInValues(value);
      if (!vs || vs.length === 0) {
        problems.push(`絞り込み「${a.label}${OP_LABELS.in}」の値を読めませんでした`);
        continue;
      }
    } else if (needsValue(op as ListOp) && value.trim() === "") {
      problems.push(`絞り込み「${a.label}${OP_LABELS[op as ListOp]}」に値がありません`);
      continue;
    }
    query.filters.push({ attribute, op: op as ListOp, value });
  }
  return { query, problems };
}

export function listHref(type: string, q: ListQuery, hash?: string): string {
  return `/ontology?${queryParams(q, { type }).toString()}${hash ? `#${hash}` : ""}`;
}

export function queryParams(q: ListQuery, base: Record<string, string> = {}): URLSearchParams {
  const sp = new URLSearchParams(base);
  if (q.sort) {
    sp.set("sort", q.sort.attribute);
    sp.set("dir", q.sort.dir);
  }
  for (const f of q.filters) sp.append("f", `${f.attribute}:${f.op}:${f.value}`);
  if (q.stat) sp.set("stat", q.stat);
  return sp;
}

export const withSort = (q: ListQuery, attribute: string, dir: "asc" | "desc"): ListQuery => ({
  ...q,
  sort: { attribute, dir },
});
export const withoutSort = (q: ListQuery): ListQuery => ({ ...q, sort: undefined });
export const withFilter = (q: ListQuery, f: ListFilter): ListQuery => ({
  ...q,
  filters: [...q.filters, f],
});
export const withoutFilter = (q: ListQuery, index: number): ListQuery => ({
  ...q,
  filters: q.filters.filter((_, i) => i !== index),
});
export const withoutFilters = (q: ListQuery): ListQuery => ({ ...q, filters: [] });
export const withStat = (q: ListQuery, attribute: string | undefined): ListQuery => ({
  ...q,
  stat: attribute,
});

export function filterText(f: ListFilter, def: { attributes: readonly ColumnDef[] }): string {
  const a = def.attributes.find((x) => x.name === f.attribute);
  const label = a?.label ?? f.attribute;
  if (f.op === "in") {
    const vs = parseInValues(f.value) ?? [];
    const shown = vs.slice(0, 3).map((v) => (v === BLANK ? "(空白)" : v));
    const more = vs.length > 3 ? ` ほか ${vs.length - 3} 件` : "";
    return `${label} ${OP_LABELS.in}: ${shown.join(", ")}${more}`;
  }
  const choice = a ? valueChoices(a)?.find((c) => c.value === f.value)?.label : undefined;
  return needsValue(f.op)
    ? `${label} ${OP_LABELS[f.op]} ${choice ?? f.value}`
    : `${label} ${OP_LABELS[f.op]}`;
}
