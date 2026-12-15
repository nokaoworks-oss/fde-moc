import { getDatasetMeta, type DatasetColumn } from "@/lib/datasets/store";
import { compareSql, kindOfType, type CompareOp, type MatchMode } from "@/lib/ontology/filter";
import { compileFormula } from "@/lib/datasets/formula";
import type { AttributeType, FormulaDef, TransformStep, UnaryStep } from "@/lib/ontology/schema";

export type Resolved = { sql: string; columns: DatasetColumn[] };

export const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;
export const lit = (s: string) => `'${String(s).replace(/'/g, "''")}'`;
const tableOf = (id: string) => `ds_${id}`;
const asSub = (r: Resolved, alias: string) => `(${r.sql}) as ${alias}`;
const hasCol = (r: Resolved, n: string) => r.columns.some((c) => c.name === n);
const typeOfR = (r: Resolved, n: string): AttributeType =>
  r.columns.find((c) => c.name === n)?.type ?? "string";

export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const cnt = seen.get(n) ?? 0;
    seen.set(n, cnt + 1);
    return cnt > 0 ? `${n}_${cnt + 1}` : n;
  });
}

export async function resolveDataset(id: string): Promise<Resolved> {
  const m = await getDatasetMeta(id);
  if (!m) throw new Error(`データセット(${id})が見つかりません`);
  return { sql: `select * from ${qid(tableOf(id))}`, columns: m.columns };
}

export type WhereCfg = {
  column: string;
  op?: CompareOp;
  value?: string;
  valueColumn?: string;
};
export type SelectCfg = {
  columns: { source: string; name: string }[];
  where: WhereCfg[];
  match?: MatchMode;
};
export function applySelect(input: Resolved, cfg: SelectCfg): Resolved {
  for (const c of cfg.columns)
    if (!hasCol(input, c.source)) throw new Error(`列「${c.source}」が入力に無い`);
  for (const w of cfg.where) {
    if (!hasCol(input, w.column)) throw new Error(`条件列「${w.column}」が入力に無い`);
    if (w.valueColumn && !hasCol(input, w.valueColumn))
      throw new Error(`比較先の列「${w.valueColumn}」が入力に無い`);
  }
  const outNames = uniqueNames(cfg.columns.map((c) => c.name));
  const selectList = cfg.columns
    .map((c, i) => `${qid(c.source)} as ${qid(outNames[i])}`)
    .join(", ");
  const where = cfg.where.map(
    (w) =>
      `(${compareSql(
        qid(w.column),
        w.valueColumn ? qid(w.valueColumn) : lit(w.value ?? ""),
        w.op ?? "eq",
        kindOfType(typeOfR(input, w.column)),
      )})`,
  );
  const joiner = cfg.match === "any" ? " or " : " and ";
  const sql =
    `select ${selectList} from ${asSub(input, "t")}` +
    (where.length ? ` where ${where.join(joiner)}` : "");
  const columns = cfg.columns.map((c, i) => ({
    name: outNames[i],
    type: typeOfR(input, c.source),
  }));
  return { sql, columns };
}

export type JoinCfg = { kind: "inner" | "left"; on: { left: string; right: string }[] };
export function applyJoin(left: Resolved, right: Resolved, cfg: JoinCfg): Resolved {
  for (const o of cfg.on) {
    if (!hasCol(left, o.left)) throw new Error(`結合キー「${o.left}」が左入力に無い`);
    if (!hasCol(right, o.right)) throw new Error(`結合キー「${o.right}」が右入力に無い`);
  }
  const used = new Set(left.columns.map((c) => c.name));
  const rcols = right.columns.map((c) => {
    let out = c.name;
    let k = 2;
    while (used.has(out)) out = `${c.name}_${k++}`;
    used.add(out);
    return { src: c.name, out, type: c.type };
  });
  const selectList = [
    ...left.columns.map((c) => `L.${qid(c.name)} as ${qid(c.name)}`),
    ...rcols.map((c) => `R.${qid(c.src)} as ${qid(c.out)}`),
  ].join(", ");
  const onClause = cfg.on.map((o) => `L.${qid(o.left)} = R.${qid(o.right)}`).join(" and ");
  const joinKw = cfg.kind === "left" ? "left join" : "inner join";
  const sql = `select ${selectList} from ${asSub(left, "L")} ${joinKw} ${asSub(right, "R")} on ${onClause}`;
  const columns = [
    ...left.columns.map((c) => ({ name: c.name, type: c.type })),
    ...rcols.map((c) => ({ name: c.out, type: c.type })),
  ];
  return { sql, columns };
}

export function applyUnion(inputs: Resolved[]): Resolved {
  const names: string[] = [];
  const typeByName = new Map<string, AttributeType>();
  for (const m of inputs)
    for (const c of m.columns)
      if (!names.includes(c.name)) {
        names.push(c.name);
        typeByName.set(c.name, c.type);
      }
  const selects = inputs.map((m) => {
    const cols = names.map((n) =>
      hasCol(m, n) ? `${qid(n)} as ${qid(n)}` : `cast(null as varchar) as ${qid(n)}`,
    );
    return `select ${cols.join(", ")} from ${asSub(m, "u")}`;
  });
  const sql = selects.join(" union all ");
  const columns = names.map((n) => ({ name: n, type: typeByName.get(n) ?? "string" }));
  return { sql, columns };
}

export type AggCfg = {
  groupBy: string[];
  aggregations: { fn: "count" | "sum" | "avg" | "min" | "max"; column?: string; name: string }[];
};
const keepsInputType = (fn: AggCfg["aggregations"][number]["fn"], t: AttributeType): boolean =>
  (fn === "min" || fn === "max") && t !== "number";

export function applyAggregate(input: Resolved, cfg: AggCfg): Resolved {
  for (const g of cfg.groupBy)
    if (!hasCol(input, g)) throw new Error(`集計キー「${g}」が入力に無い`);
  for (const a of cfg.aggregations) {
    if (a.fn !== "count" && !a.column) throw new Error(`${a.fn} には対象列が必要です`);
    if (a.column && !hasCol(input, a.column)) throw new Error(`集計列「${a.column}」が入力に無い`);
  }
  const outNames = uniqueNames([...cfg.groupBy, ...cfg.aggregations.map((a) => a.name)]);
  const g = cfg.groupBy.length;
  const groupSel = cfg.groupBy.map((col, i) => `${qid(col)} as ${qid(outNames[i])}`);
  const aggSel = cfg.aggregations.map((a, i) => {
    const out = qid(outNames[g + i]);
    if (a.fn === "count")
      return a.column ? `count(${qid(a.column)}) as ${out}` : `count(*) as ${out}`;
    const col = a.column as string;
    return keepsInputType(a.fn, typeOfR(input, col))
      ? `${a.fn}(${qid(col)}) as ${out}`
      : `${a.fn}(try_cast(${qid(col)} as double)) as ${out}`;
  });
  const sql =
    `select ${[...groupSel, ...aggSel].join(", ")} from ${asSub(input, "t")}` +
    (g ? ` group by ${cfg.groupBy.map((col) => qid(col)).join(", ")}` : "");
  const columns: DatasetColumn[] = [
    ...cfg.groupBy.map((col, i) => ({ name: outNames[i], type: typeOfR(input, col) })),
    ...cfg.aggregations.map((a, i) => ({
      name: outNames[g + i],
      type:
        a.fn !== "count" && a.column && keepsInputType(a.fn, typeOfR(input, a.column))
          ? typeOfR(input, a.column)
          : ("number" as AttributeType),
    })),
  ];
  return { sql, columns };
}

export function applyColumnSelect(input: Resolved, columns: string[]): Resolved {
  for (const c of columns)
    if (!hasCol(input, c)) throw new Error(`列「${c}」が入力に無い`);
  const selectList = columns.map((c) => `${qid(c)} as ${qid(c)}`).join(", ");
  const sql = `select ${selectList} from ${asSub(input, "t")}`;
  return { sql, columns: columns.map((c) => ({ name: c, type: typeOfR(input, c) })) };
}

export function applyRename(input: Resolved, renames: { from: string; to: string }[]): Resolved {
  const renameMap = new Map(renames.map((r) => [r.from, r.to]));
  for (const r of renames)
    if (!hasCol(input, r.from)) throw new Error(`列「${r.from}」が入力に無い`);
  const selectList = input.columns
    .map((c) => {
      const to = renameMap.get(c.name);
      return to ? `${qid(c.name)} as ${qid(to)}` : `${qid(c.name)} as ${qid(c.name)}`;
    })
    .join(", ");
  const sql = `select ${selectList} from ${asSub(input, "t")}`;
  const columns = input.columns.map((c) => ({
    name: renameMap.get(c.name) ?? c.name,
    type: c.type,
  }));
  return { sql, columns };
}

export function applySort(input: Resolved, by: { column: string; order: "asc" | "desc" }[]): Resolved {
  for (const b of by)
    if (!hasCol(input, b.column)) throw new Error(`ソート列「${b.column}」が入力に無い`);
  const orderClause = by.map((b) => `${qid(b.column)} ${b.order}`).join(", ");
  const sql = `select * from ${asSub(input, "t")} order by ${orderClause}`;
  return { sql, columns: [...input.columns] };
}

export function applyDeduplicate(input: Resolved, columns: string[]): Resolved {
  for (const c of columns)
    if (!hasCol(input, c)) throw new Error(`重複除去キー「${c}」が入力に無い`);
  if (columns.length === 0) {
    const sql = `select distinct * from ${asSub(input, "t")}`;
    return { sql, columns: [...input.columns] };
  }
  const partition = columns.map((c) => qid(c)).join(", ");
  const cols = input.columns.map((c) => qid(c.name)).join(", ");
  const sql = `select ${cols} from (select *, row_number() over (partition by ${partition}) as __rn from ${asSub(input, "t")}) where __rn = 1`;
  return { sql, columns: [...input.columns] };
}

export function applyLimit(input: Resolved, count: number): Resolved {
  const sql = `select * from ${asSub(input, "t")} limit ${Math.max(1, Math.floor(count))}`;
  return { sql, columns: [...input.columns] };
}

export function applyFillNull(input: Resolved, fills: { column: string; value: string }[]): Resolved {
  const fillMap = new Map(fills.map((f) => [f.column, f.value]));
  for (const f of fills)
    if (!hasCol(input, f.column)) throw new Error(`列「${f.column}」が入力に無い`);
  const selectList = input.columns
    .map((c) => {
      const v = fillMap.get(c.name);
      return v !== undefined
        ? `coalesce(${qid(c.name)}, ${lit(v)}) as ${qid(c.name)}`
        : `${qid(c.name)} as ${qid(c.name)}`;
    })
    .join(", ");
  const sql = `select ${selectList} from ${asSub(input, "t")}`;
  return { sql, columns: [...input.columns] };
}

export function applyCompute(input: Resolved, name: string, formula: FormulaDef): Resolved {
  const compiled = compileFormula(
    formula,
    input.columns.map((c) => c.name),
  );
  const sql = `select *, ${compiled.sql} as ${qid(name)} from ${asSub(input, "t")}`;
  const columns: DatasetColumn[] = [...input.columns, { name, type: compiled.type }];
  return { sql, columns };
}

function padExpr(fn: "lpad" | "rpad", q: string, width: string, fill: string): string {
  const n = Math.max(1, Math.floor(Number(width) || 1));
  const c = (fill === "" ? "0" : fill).slice(0, 1);
  const v = `cast(${q} as varchar)`;
  return `case when length(${v}) >= ${n} then ${v} else ${fn}(${v}, ${n}, ${lit(c)}) end`;
}

export type TextFnName = "trim" | "upper" | "lower" | "left" | "right" | "substring" | "replace" | "length" | "concat" | "padStart" | "padEnd";
export function applyText(input: Resolved, fn: TextFnName, column: string, output: string, arg1: string, arg2: string): Resolved {
  if (!hasCol(input, column)) throw new Error(`列「${column}」が入力に無い`);
  const q = qid(column);
  let expr: string;
  let outType: AttributeType = "string";
  switch (fn) {
    case "trim":    expr = `trim(${q})`; break;
    case "upper":   expr = `upper(${q})`; break;
    case "lower":   expr = `lower(${q})`; break;
    case "left":    expr = `left(${q}, ${Number(arg1) || 1})`; break;
    case "right":   expr = `right(${q}, ${Number(arg1) || 1})`; break;
    case "substring": expr = `substring(${q}, ${Number(arg1) || 1}, ${Number(arg2) || 1})`; break;
    case "replace": expr = `replace(${q}, ${lit(arg1)}, ${lit(arg2)})`; break;
    case "length":  expr = `length(${q})`; outType = "number"; break;
    case "concat":  expr = `concat(${q}, ${arg1 ? lit(arg1) : "''"})`; break;
    case "padStart": expr = padExpr("lpad", q, arg1, arg2); break;
    case "padEnd":   expr = padExpr("rpad", q, arg1, arg2); break;
    default: expr = q;
  }
  const inPlace = output === column;
  const selectList = input.columns
    .map((c) => (inPlace && c.name === column ? `${expr} as ${qid(output)}` : `${qid(c.name)} as ${qid(c.name)}`))
    .join(", ");
  const sql = inPlace
    ? `select ${selectList} from ${asSub(input, "t")}`
    : `select *, ${expr} as ${qid(output)} from ${asSub(input, "t")}`;
  const columns: DatasetColumn[] = inPlace
    ? input.columns.map((c) => (c.name === column ? { name: output, type: outType } : c))
    : [...input.columns, { name: output, type: outType }];
  return { sql, columns };
}

export type MathFnName = "round" | "abs" | "ceil" | "floor";
export function applyMath(input: Resolved, fn: MathFnName, column: string, output: string, precision: number): Resolved {
  if (!hasCol(input, column)) throw new Error(`列「${column}」が入力に無い`);
  const q = `try_cast(${qid(column)} as double)`;
  let expr: string;
  switch (fn) {
    case "round": expr = `cast(round(${q}, ${precision}) as varchar)`; break;
    case "abs":   expr = `cast(abs(${q}) as varchar)`; break;
    case "ceil":  expr = `cast(ceil(${q}) as varchar)`; break;
    case "floor": expr = `cast(floor(${q}) as varchar)`; break;
    default: expr = q;
  }
  const inPlace = output === column;
  const selectList = input.columns
    .map((c) => (inPlace && c.name === column ? `${expr} as ${qid(output)}` : `${qid(c.name)} as ${qid(c.name)}`))
    .join(", ");
  const sql = inPlace
    ? `select ${selectList} from ${asSub(input, "t")}`
    : `select *, ${expr} as ${qid(output)} from ${asSub(input, "t")}`;
  const columns: DatasetColumn[] = inPlace
    ? input.columns.map((c) => (c.name === column ? { name: output, type: "number" } : c))
    : [...input.columns, { name: output, type: "number" }];
  return { sql, columns };
}

export type DatePartName = "year" | "month" | "day" | "dayofweek";
export function applyDateExtract(input: Resolved, fn: DatePartName, column: string, output: string): Resolved {
  if (!hasCol(input, column)) throw new Error(`列「${column}」が入力に無い`);
  const q = `try_cast(${qid(column)} as date)`;
  let expr: string;
  switch (fn) {
    case "year":      expr = `cast(year(${q}) as varchar)`; break;
    case "month":     expr = `cast(month(${q}) as varchar)`; break;
    case "day":       expr = `cast(day(${q}) as varchar)`; break;
    case "dayofweek": expr = `cast(dayofweek(${q}) as varchar)`; break;
    default: expr = q;
  }
  const sql = `select *, ${expr} as ${qid(output)} from ${asSub(input, "t")}`;
  const columns: DatasetColumn[] = [...input.columns, { name: output, type: "number" }];
  return { sql, columns };
}

export type CastCfg = { casts: { column: string; type: AttributeType }[] };
export function applyCast(input: Resolved, cfg: CastCfg): Resolved {
  for (const cst of cfg.casts)
    if (!hasCol(input, cst.column)) throw new Error(`列「${cst.column}」が入力に無い`);
  const castType = new Map(cfg.casts.map((cst) => [cst.column, cst.type]));
  const exprOf = (col: string, t: AttributeType): string => {
    const q = qid(col);
    if (t === "number")
      return (
        `coalesce(case when try_cast(${q} as double) = floor(try_cast(${q} as double))` +
        ` then cast(cast(try_cast(${q} as double) as bigint) as varchar)` +
        ` else cast(try_cast(${q} as double) as varchar) end, '')`
      );
    if (t === "boolean") return `coalesce(cast(try_cast(${q} as boolean) as varchar), '')`;
    if (t === "date") return `coalesce(strftime(try_cast(${q} as date), '%Y-%m-%d'), '')`;
    return q;
  };
  const selectList = input.columns
    .map((c) => {
      const t = castType.get(c.name);
      return t ? `${exprOf(c.name, t)} as ${qid(c.name)}` : `${qid(c.name)} as ${qid(c.name)}`;
    })
    .join(", ");
  const sql = `select ${selectList} from ${asSub(input, "t")}`;
  const columns = input.columns.map((c) => ({
    name: c.name,
    type: castType.get(c.name) ?? c.type,
  }));
  return { sql, columns };
}

export function applyUnaryStep(input: Resolved, s: UnaryStep): Resolved {
  switch (s.op) {
    case "filter":
      return applySelect(input, {
        columns: input.columns.map((c) => ({ source: c.name, name: c.name })),
        where: s.where,
        match: s.match,
      });
    case "cast":
      return applyCast(input, { casts: s.casts });
    case "aggregate":
      return applyAggregate(input, { groupBy: s.groupBy, aggregations: s.aggregations });
    case "select":
      return applyColumnSelect(input, s.columns);
    case "rename":
      return applyRename(input, s.renames);
    case "sort":
      return applySort(input, s.by);
    case "deduplicate":
      return applyDeduplicate(input, s.columns);
    case "limit":
      return applyLimit(input, s.count);
    case "fillNull":
      return applyFillNull(input, s.fills);
    case "compute":
      return applyCompute(input, s.name, s.formula);
    case "text":
      return applyText(input, s.fn, s.column, s.output, s.arg1, s.arg2);
    case "math":
      return applyMath(input, s.fn, s.column, s.output, s.precision);
    case "dateExtract":
      return applyDateExtract(input, s.fn, s.column, s.output);
  }
}

export async function applyStep(input: Resolved, s: TransformStep): Promise<Resolved> {
  if (s.op === "join")
    return applyJoin(input, await resolveDataset(s.dataset), { kind: s.kind, on: s.on });
  if (s.op === "union") return applyUnion([input, await resolveDataset(s.dataset)]);
  return applyUnaryStep(input, s);
}
