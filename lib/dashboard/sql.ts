import type { TileMeasure } from "@/lib/ontology/schema";
import {
  conditionGroupsToSql,
  conditionsToSql,
  type Condition,
  type KindOf,
  type MatchMode,
  type SqlFragment,
} from "@/lib/ontology/filter";

function assertSafeAttribute(name: string): void {
  if (name.includes('"') || name.includes("\\"))
    throw new Error(`属性名に使えない文字が含まれています: ${name}`);
}

export function attrExpr(name: string): string {
  assertSafeAttribute(name);
  return `json_extract_string(attrs, '$."${name.replace(/'/g, "''")}"')`;
}

export const textExpr = (name: string) => `coalesce(${attrExpr(name)}, '')`;

export const numExpr = (name: string) =>
  `coalesce(try_cast(replace(${attrExpr(name)}, ',', '') as double), 0)`;

export function measureExpr(m: TileMeasure | undefined): string {
  const fn = m?.fn ?? "count";
  if (fn === "count" || !m?.attribute) return "count(*)";
  const v = numExpr(m.attribute);
  switch (fn) {
    case "sum":
      return `coalesce(sum(${v}), 0)`;
    case "avg":
      return `coalesce(floor(avg(${v}) + 0.5), 0)`;
    case "min":
      return `coalesce(min(${v}), 0)`;
    case "max":
      return `coalesce(max(${v}), 0)`;
    default:
      return "count(*)";
  }
}

export function orderExpr(attribute: string, numeric: boolean): string {
  return numeric ? numExpr(attribute) : `${textExpr(attribute)} collate ja`;
}

export function whereOf(
  filters: readonly Condition[],
  match: MatchMode = "all",
  kindOf?: KindOf,
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const cond = conditionsToSql(filters, attrExpr, 1, match, kindOf);
  if (!required) return { sql: `type = $1 and (${cond.sql})`, params: cond.params };
  const req = conditionGroupsToSql(required, attrExpr, 1 + cond.params.length, kindOf);
  return {
    sql: `type = $1 and (${cond.sql}) and (${req.sql})`,
    params: [...cond.params, ...req.params],
  };
}

export function measureSql(
  type: string,
  filters: readonly Condition[],
  measure: TileMeasure | undefined,
  match: MatchMode = "all",
  kindOf?: KindOf,
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const w = whereOf(filters, match, kindOf, required);
  return {
    sql: `select ${measureExpr(measure)} as v from objects where ${w.sql}`,
    params: [type, ...w.params],
  };
}

export function tableSql(
  type: string,
  filters: readonly Condition[],
  columns: readonly string[],
  sort: readonly { attribute: string; order: "asc" | "desc"; numeric?: boolean }[],
  limit: number,
  match: MatchMode = "all",
  kindOf?: KindOf,
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const w = whereOf(filters, match, kindOf, required);
  const cols = columns.map((c) => `${textExpr(c)} as ${`"${c.replace(/"/g, '""')}"`}`);
  const order = sort.length
    ? sort
        .map(
          (s) =>
            `${orderExpr(s.attribute, s.numeric ?? false)} ${s.order === "desc" ? "desc" : "asc"}`,
        )
        .concat("id")
        .join(", ")
    : "id";
  return {
    sql:
      `select id as __id${cols.length ? ", " + cols.join(", ") : ""} ` +
      `from objects where ${w.sql} order by ${order} limit ${Number(limit)}`,
    params: [type, ...w.params],
  };
}

export function groupSql(
  type: string,
  filters: readonly Condition[],
  groupBy: string,
  measure: TileMeasure | undefined,
  byValue: { order: "asc" | "desc" } | undefined,
  match: MatchMode = "all",
  kindOf?: KindOf,
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const w = whereOf(filters, match, kindOf, required);
  const key = `case when ${textExpr(groupBy)} = '' then '(未設定)' else ${attrExpr(groupBy)} end`;
  const order = byValue ? `v ${byValue.order === "desc" ? "desc" : "asc"}` : "k collate ja asc";
  return {
    sql:
      `select ${key} as k, ${measureExpr(measure)} as v ` +
      `from objects where ${w.sql} group by k order by ${order}`,
    params: [type, ...w.params],
  };
}
