import { getDatasetMeta, type DatasetColumn } from "@/lib/datasets/store";
import { compareSql, kindOfType, type CompareOp, type MatchMode } from "@/lib/ontology/filter";
import { compileFormula } from "@/lib/datasets/formula";
import type { AttributeType, FormulaDef, TransformStep, UnaryStep } from "@/lib/ontology/schema";

/**
 * SQL 合成の共通基盤（server専用・純関数）。
 * 各加工オペを「解決済み入力(Resolved) → 解決済み出力(Resolved)」の変換として実装する。
 * Resolved.sql は入力を生成する SELECT。オペはこれをサブクエリとして包み、次段へ渡す。
 * これにより「データセットID指定の単発変換(transform.ts)」も「ノードグラフ合成(pipeline-graph.ts)」も
 * 同一ロジックを共有できる。識別子は qid、リテラルは lit でエスケープ（インジェクション防止）。
 */

export type Resolved = { sql: string; columns: DatasetColumn[] };

export const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;
export const lit = (s: string) => `'${String(s).replace(/'/g, "''")}'`;
const tableOf = (id: string) => `ds_${id}`;
const asSub = (r: Resolved, alias: string) => `(${r.sql}) as ${alias}`;
const hasCol = (r: Resolved, n: string) => r.columns.some((c) => c.name === n);
const typeOfR = (r: Resolved, n: string): AttributeType =>
  r.columns.find((c) => c.name === n)?.type ?? "string";

/** 出力列名を一意化（重複はサフィックス）。 */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const cnt = seen.get(n) ?? 0;
    seen.set(n, cnt + 1);
    return cnt > 0 ? `${n}_${cnt + 1}` : n;
  });
}

/** データセットID → 解決済み入力（物理テーブルを読む SELECT）。 */
export async function resolveDataset(id: string): Promise<Resolved> {
  const m = await getDatasetMeta(id);
  if (!m) throw new Error(`データセット(${id})が見つかりません`);
  return { sql: `select * from ${qid(tableOf(id))}`, columns: m.columns };
}

export type WhereCfg = {
  column: string;
  op?: CompareOp;
  value?: string;
  /** value の代わりに別の列と比べる。 */
  valueColumn?: string;
};
export type SelectCfg = {
  columns: { source: string; name: string }[];
  where: WhereCfg[];
  /** 条件のつなぎ方（すべて／いずれか）。既定は all。 */
  match?: MatchMode;
};
/** 加工: 列の抽出・改名・行フィルタ。 */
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
  // 比較の意味は lib/ontology/filter.ts の 1 か所だけ（画面の絞り込み・検証と同じ規則）。
  // ここで独自に組み立てると「含む」が大文字小文字を無視する／しないのような食い違いが出る。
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
/** 結合(JOIN): 右の列名が左と衝突したらサフィックスで一意化。 */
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

/** ユニオン: 列名で整列して縦積み（欠けは NULL）。 */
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
/** 集計(GROUP BY): count は整数、sum/avg/min/max は数値（try_cast）。 */
/**
 * min/max は数でない列にも使える（最終実施日・最後の状態）。
 * 数として扱うと `try_cast(日付 as double)` が NULL になり、結果が全行 NULL・型 number になる
 * ―― 件数だけ合っていて中身が空なので、気づかないまま使われる。
 * 数でないと意味がない sum/avg は、これまでどおり数として扱う。
 */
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

/* ── 列選択・並替 ── */
export function applyColumnSelect(input: Resolved, columns: string[]): Resolved {
  for (const c of columns)
    if (!hasCol(input, c)) throw new Error(`列「${c}」が入力に無い`);
  const selectList = columns.map((c) => `${qid(c)} as ${qid(c)}`).join(", ");
  const sql = `select ${selectList} from ${asSub(input, "t")}`;
  return { sql, columns: columns.map((c) => ({ name: c, type: typeOfR(input, c) })) };
}

/* ── 列名変更 ── */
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

/* ── ソート ── */
export function applySort(input: Resolved, by: { column: string; order: "asc" | "desc" }[]): Resolved {
  for (const b of by)
    if (!hasCol(input, b.column)) throw new Error(`ソート列「${b.column}」が入力に無い`);
  const orderClause = by.map((b) => `${qid(b.column)} ${b.order}`).join(", ");
  const sql = `select * from ${asSub(input, "t")} order by ${orderClause}`;
  return { sql, columns: [...input.columns] };
}

/* ── 重複除去 ── */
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

/* ── 行数制限 ── */
export function applyLimit(input: Resolved, count: number): Resolved {
  const sql = `select * from ${asSub(input, "t")} limit ${Math.max(1, Math.floor(count))}`;
  return { sql, columns: [...input.columns] };
}

/* ── NULL埋め ── */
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

/* ── 計算列追加 ── */
/**
 * 計算列。式は宣言（木）で受け取り、コンパイラが SQL にする。
 * 生の SQL 文字列は受け取らない ―― 定義から任意の SQL が実行される穴を残さないため。
 * 結果の型もコンパイラが決めるので、これまでのように全部 string で登録されない。
 */
export function applyCompute(input: Resolved, name: string, formula: FormulaDef): Resolved {
  const compiled = compileFormula(
    formula,
    input.columns.map((c) => c.name),
  );
  const sql = `select *, ${compiled.sql} as ${qid(name)} from ${asSub(input, "t")}`;
  const columns: DatasetColumn[] = [...input.columns, { name, type: compiled.type }];
  return { sql, columns };
}

/* ── テキスト関数 ── */
/**
 * 桁合わせ（0埋め）。既定の埋め文字は `0`。
 *
 * **桁数より長い値は埋めずにそのまま通す。** DuckDB の lpad / rpad は長い値を
 * 切り落とすが、切られたことは結果から分からない ―― コードの桁を揃えるための
 * 加工で元の値を失うと、突き合わせの鍵が静かに別物になる。
 */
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

/* ── 数値関数 ── */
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

/* ── 日付部分抽出 ── */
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
/** 型変換: 値を目標型で正規化して VARCHAR に戻す（物理は VARCHAR 維持・無効値は空）。型はメタに記録。 */
export function applyCast(input: Resolved, cfg: CastCfg): Resolved {
  for (const cst of cfg.casts)
    if (!hasCol(input, cst.column)) throw new Error(`列「${cst.column}」が入力に無い`);
  const castType = new Map(cfg.casts.map((cst) => [cst.column, cst.type]));
  const exprOf = (col: string, t: AttributeType): string => {
    const q = qid(col);
    // 整数は "2026.0" ではなく "2026" にする（年度・コード等の値がそのまま比較・表示に使われるため）
    if (t === "number")
      return (
        `coalesce(case when try_cast(${q} as double) = floor(try_cast(${q} as double))` +
        ` then cast(cast(try_cast(${q} as double) as bigint) as varchar)` +
        ` else cast(try_cast(${q} as double) as varchar) end, '')`
      );
    if (t === "boolean") return `coalesce(cast(try_cast(${q} as boolean) as varchar), '')`;
    if (t === "date") return `coalesce(strftime(try_cast(${q} as date), '%Y-%m-%d'), '')`;
    return q; // string / enum はそのまま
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

/**
 * 1 入力のステップを 1 段適用する。**加工の種類を分岐する場所はここだけ。**
 *
 * かつてこの分岐は線形（transform.ts の composeSteps）とグラフ
 * （pipeline-graph.ts の composeGraph）に別々に書かれていて、グラフ側は
 * 6 種類しか知らなかった。ステップを足したのに片方の画面では使えない、という
 * ずれが静かに起きるので、分岐を 1 本にして両方がこれを呼ぶ形にしてある。
 *
 * ステップを足すときに触るのは「schema の unaryStepOptions」と「ここ」の 2 つだけ。
 */
export function applyUnaryStep(input: Resolved, s: UnaryStep): Resolved {
  switch (s.op) {
    case "filter":
      // 絞り込みは「全列そのまま＋条件」の射影として表す（列の増減をしない）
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

/**
 * 線形のステップ列の 1 段を適用する（パイプラインの直列・分析ボードの共通の口）。
 *
 * 2 入力の結合・ユニオンは、線形では相手を定義に書く（グラフでは接続が供給する）。
 * その違いだけをここで吸収し、1 入力の加工は applyUnaryStep に渡す。
 */
export async function applyStep(input: Resolved, s: TransformStep): Promise<Resolved> {
  if (s.op === "join")
    return applyJoin(input, await resolveDataset(s.dataset), { kind: s.kind, on: s.on });
  if (s.op === "union") return applyUnion([input, await resolveDataset(s.dataset)]);
  return applyUnaryStep(input, s);
}
