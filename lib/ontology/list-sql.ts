import type { ObjectDef } from "@/lib/ontology/schema";
import {
  asNum,
  compareSql,
  conditionGroupsToSql,
  conditionsToSql,
  kindLookup,
  type Condition,
  type SqlFragment,
} from "@/lib/ontology/filter";
import { attrExpr } from "@/lib/dashboard/sql";
import {
  BLANK,
  parseInValues,
  type ColumnDef,
  type ListFilter,
  type ListQuery,
} from "@/lib/ontology/list-query";
import type { BucketPlan } from "@/lib/ontology/list-buckets";

type Required = readonly (readonly Condition[])[] | undefined;

export type ListSource = {
  from: string;
  base: SqlFragment;
  col: (name: string) => string;
  columns: readonly ColumnDef[];
  select: string;
  tieBreak: string;
};

export function objectSource(type: string, def: ObjectDef): ListSource {
  return {
    from: "objects",
    base: { sql: "type = $1", params: [type] },
    col: attrExpr,
    columns: def.attributes,
    select: "id, attrs",
    tieBreak: "id",
  };
}

const textOf = (src: ListSource, name: string) => `coalesce(${src.col(name)}, '')`;

const toConditions = (fs: readonly ListFilter[]): Condition[] =>
  fs.flatMap((f) =>
    f.op === "in" ? [] : [{ attribute: f.attribute, op: f.op, value: f.value }],
  );

function inSql(src: ListSource, fs: readonly ListFilter[], first: number): SqlFragment {
  const kindOf = kindLookup(src.columns);
  const params: string[] = [];
  const parts = fs
    .filter((f) => f.op === "in")
    .map((f) => {
      const left = src.col(f.attribute);
      const terms = (parseInValues(f.value) ?? []).map((v) => {
        if (v === BLANK) return compareSql(left, "", "empty");
        params.push(v);
        return compareSql(left, `$${first + params.length}`, "eq", kindOf(f.attribute));
      });
      return `(${terms.length > 0 ? terms.join(" or ") : "false"})`;
    });
  return { sql: parts.length > 0 ? parts.join(" and ") : "true", params };
}

function where(src: ListSource, filters: readonly ListFilter[], required: Required): SqlFragment {
  const kindOf = kindLookup(src.columns);
  const cond = conditionsToSql(toConditions(filters), src.col, src.base.params.length, "all", kindOf);
  let sql = `${src.base.sql} and (${cond.sql})`;
  let params = [...src.base.params, ...cond.params];
  if (required) {
    const req = conditionGroupsToSql(required, src.col, params.length, kindOf);
    sql += ` and (${req.sql})`;
    params = [...params, ...req.params];
  }
  const inn = inSql(src, filters, params.length);
  if (inn.params.length === 0 && inn.sql === "true") return { sql, params };
  return { sql: `${sql} and (${inn.sql})`, params: [...params, ...inn.params] };
}

function orderOf(src: ListSource, sort: ListQuery["sort"]): string {
  if (!sort) return src.tieBreak;
  const attr = src.columns.find((a) => a.name === sort.attribute);
  const dir = sort.dir === "desc" ? "desc" : "asc";
  const e = src.col(sort.attribute);
  if (attr?.type === "number") return `${asNum(e)} ${dir} nulls last, ${src.tieBreak}`;
  const t = textOf(src, sort.attribute);
  return `(trim(${t}) = '') asc, ${t} collate ja ${dir}, ${src.tieBreak}`;
}

export function listRowsSql(
  src: ListSource,
  q: ListQuery,
  required: Required,
  limit: number,
): SqlFragment {
  const w = where(src, q.filters, required);
  return {
    sql:
      `select ${src.select} from ${src.from} where ${w.sql} ` +
      `order by ${orderOf(src, q.sort)} limit ${Number(limit)}`,
    params: w.params,
  };
}

export function listCountSql(
  src: ListSource,
  filters: readonly ListFilter[],
  required: Required,
): SqlFragment {
  const w = where(src, filters, required);
  return { sql: `select count(*) as v from ${src.from} where ${w.sql}`, params: w.params };
}

export function statsSql(
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
): SqlFragment {
  const w = where(src, filters, required);
  const attr = src.columns.find((a) => a.name === attribute);
  const v = textOf(src, attribute);
  const filled = `trim(${v}) <> ''`;
  const cols = [
    "count(*) as n",
    `count_if(${filled}) as filled`,
    `count(distinct nullif(trim(${v}), '')) as kinds`,
  ];
  if (attr?.type === "number") {
    const num = asNum(src.col(attribute));
    cols.push(
      `count(${num}) as readable`,
      `sum(${num}) as sum`,
      `avg(${num}) as avg`,
      `min(${num}) as min`,
      `max(${num}) as max`,
      `median(${num}) as median`,
      `coalesce(bool_and(${num} = floor(${num})), true) as all_int`,
    );
  } else if (attr?.type === "date") {
    cols.push(`min(nullif(trim(${v}), '')) as min`, `max(nullif(trim(${v}), '')) as max`);
  }
  return {
    sql: `select ${cols.join(", ")} from ${src.from} where ${w.sql}`,
    params: w.params,
  };
}

export function numericBucketsSql(
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
  plan: BucketPlan,
): SqlFragment {
  const w = where(src, filters, required);
  const num = asNum(src.col(attribute));
  const lit = (v: number) => {
    if (!Number.isFinite(v)) throw new Error("区間の計算に失敗しました");
    return String(v);
  };
  return {
    sql:
      `select least(cast(floor((${num} - ${lit(plan.min)}) / ${lit(plan.step)}) as integer), ${plan.n - 1}) as b, ` +
      `count(*) as v from ${src.from} where ${w.sql} and ${num} is not null group by b order by b`,
    params: w.params,
  };
}

export function dateDecadesSql(
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
): SqlFragment {
  const w = where(src, filters, required);
  const v = `trim(${textOf(src, attribute)})`;
  return {
    sql:
      `select substr(${v}, 1, 3) || '0年代' as k, count(*) as v from ${src.from} ` +
      `where ${w.sql} and regexp_matches(${v}, '^[0-9]{4}') group by k order by k`,
    params: w.params,
  };
}

export function topValuesSql(
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
  limit = 10,
): SqlFragment {
  const w = where(src, filters, required);
  const v = `trim(${textOf(src, attribute)})`;
  return {
    sql:
      `select ${v} as k, count(*) as v from ${src.from} where ${w.sql} and ${v} <> '' ` +
      `group by k order by v desc, k limit ${Number(limit)}`,
    params: w.params,
  };
}

export function columnValuesSql(
  src: ListSource,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
  search: string,
  limit: number,
): SqlFragment {
  const w = where(src, filters, required);
  const v = `trim(${textOf(src, attribute)})`;
  const params = [...w.params];
  let match = "";
  if (search.trim() !== "") {
    params.push(search.trim());
    match = ` and contains(${v}, $${params.length})`;
  }
  return {
    sql:
      `select ${v} as k, count(*) as v from ${src.from} where ${w.sql}${match} ` +
      `group by k order by v desc, k limit ${Number(limit) + 1}`,
    params,
  };
}
