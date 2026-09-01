import { asNum, asStr, compareSql } from "@/lib/ontology/filter";
import type { AttributeType, FormulaDef } from "@/lib/ontology/schema";

/**
 * 計算列の式（宣言）を SQL に翻訳する（純関数・server/client 共用）。
 *
 * ここが「生の SQL を書かせない」ための土台。定義に入るのは木であって文字列ではないので、
 * 保存された定義から任意の SQL が実行されることはない（列名は実在確認、値はリテラル化）。
 *
 * もう 1 つの役割は **数値の読み替えを引き受けること**。データセットの列はすべて VARCHAR
 * 保持なので、素直に足すと文字列連結になる。これまでは定義の側に
 * `cast(coalesce(try_cast(debit as bigint),0) as bigint)` のような呪文が並んでいた。
 * 読み替えはここ 1 か所の責務にする。
 *
 * 比較（場合分けの条件）は lib/ontology/filter.ts の compareSql をそのまま使う。
 * 絞り込み・検証・計算列で「≧」の意味が違う、という事態を起こさないため。
 */

/** 式の結果として宣言する型。日付は文字列として持つ（列は VARCHAR 保持）。 */
export type FormulaType = Extract<AttributeType, "string" | "number">;

export type Compiled = { sql: string; type: FormulaType };

/** SQL の文字列リテラル。値は必ずこれを通す＝式に値を素で埋め込まない。 */
const lit = (s: string) => `'${String(s).replace(/'/g, "''")}'`;
const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * 数値として読む（読めなければ 0）。列は VARCHAR 保持なので計算前に必ず通す。
 * すでに数値になっている式（month(...) や計算結果）はそのまま使う ――
 * 文字列前提の読み替えを重ねると DuckDB が型で弾く。
 */
const num = (c: Compiled) => (c.type === "number" ? c.sql : `coalesce(${asNum(c.sql)}, 0)`);
/** 文字列として読む。 */
const str = (c: Compiled) => asStr(`cast(${c.sql} as varchar)`);
/**
 * 比較に渡す形。比較の意味は lib/ontology/filter.ts に任せたいので、
 * 向こうが前提にしている「文字列として来る」に合わせる（数値かどうかは向こうが見る）。
 */
const cmpArg = (c: Compiled) => (c.type === "number" ? `cast(${c.sql} as varchar)` : c.sql);
/** 日付として読む（読めなければ NULL）。 */
const date = (e: string) => `try_cast(${e} as date)`;

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormulaError";
  }
}

/** 数値だけを返す関数（引数の型によらず結果は数値）。 */
const NUMERIC_FNS = new Set(["year", "month", "day", "dateDiffDays", "round", "abs", "length"]);

/**
 * 式を SQL にする。`columns` は入力に実在する列名 ―― ここに無い列を参照したら
 * その場で失敗させる。保存できてしまうと、ずっとあとの再計算で初めて落ちる。
 */
export function compileFormula(f: FormulaDef, columns: readonly string[]): Compiled {
  switch (f.kind) {
    case "column": {
      if (!columns.includes(f.column))
        throw new FormulaError(`列「${f.column}」が入力にありません`);
      return { sql: qid(f.column), type: "string" };
    }
    case "value": {
      const isNum = f.value.trim() !== "" && Number.isFinite(Number(f.value.replace(/,/g, "")));
      return { sql: lit(f.value), type: isNum ? "number" : "string" };
    }
    case "calc": {
      const l = compileFormula(f.left, columns);
      const r = compileFormula(f.right, columns);
      if (f.op === "//")
        // 整数の割り算。0 で割ると SQL が落ちるので、その場合は空（NULL）にする
        return {
          sql: `(cast(${num(l)} as bigint) // nullif(cast(${num(r)} as bigint), 0))`,
          type: "number",
        };
      if (f.op === "/")
        return { sql: `(${num(l)} / nullif(${num(r)}, 0))`, type: "number" };
      return { sql: `(${num(l)} ${f.op} ${num(r)})`, type: "number" };
    }
    case "concat": {
      const parts = f.parts.map((p) => str(compileFormula(p, columns)));
      return { sql: `concat(${parts.join(", ")})`, type: "string" };
    }
    case "if": {
      const branches = f.branches.map((b) => ({
        when: b.when
          .map((w) =>
            compareSql(
              cmpArg(compileFormula(w.left, columns)),
              w.op === "empty" || w.op === "notEmpty"
                ? ""
                : cmpArg(compileFormula(w.right, columns)),
              w.op,
            ),
          )
          .map((sql) => `(${sql})`)
          .join(" and "),
        then: compileFormula(b.then, columns),
      }));
      const otherwise = compileFormula(f.else, columns);
      // 枝の型が揃っていれば数値のまま、混ざっていれば文字列に寄せる
      // （DuckDB に型合わせを任せると、片方が数値で片方が文字だと落ちる）
      const allNumber =
        branches.every((b) => b.then.type === "number") && otherwise.type === "number";
      const out = (c: Compiled) => (allNumber ? num(c) : `cast(${c.sql} as varchar)`);
      const whens = branches.map((b) => `when ${b.when} then ${out(b.then)}`).join(" ");
      return {
        sql: `(case ${whens} else ${out(otherwise)} end)`,
        type: allNumber ? "number" : "string",
      };
    }
    case "fn":
      return compileFn(f, columns);
  }
}

function compileFn(
  f: Extract<FormulaDef, { kind: "fn" }>,
  columns: readonly string[],
): Compiled {
  const args = f.args.map((a) => compileFormula(a, columns));
  const need = (n: number) => {
    if (args.length < n) throw new FormulaError(`「${f.fn}」には ${n} つの値が必要です`);
  };
  const type: FormulaType = NUMERIC_FNS.has(f.fn) ? "number" : "string";

  switch (f.fn) {
    case "year":
    case "month":
    case "day":
      need(1);
      return { sql: `${f.fn}(${date(args[0].sql)})`, type };
    case "yearMonth":
      need(1);
      return { sql: `strftime(${date(args[0].sql)}, '%Y-%m')`, type };
    case "dateDiffDays":
      need(2);
      return { sql: `date_diff('day', ${date(args[0].sql)}, ${date(args[1].sql)})`, type };
    case "round":
      need(1);
      // 2 つめは小数点以下の桁数（省略時は 0）
      return {
        sql: `round(${num(args[0])}, ${args[1] ? `cast(${num(args[1])} as integer)` : 0})`,
        type,
      };
    case "abs":
      need(1);
      return { sql: `abs(${num(args[0])})`, type };
    case "length":
      need(1);
      return { sql: `length(${str(args[0])})`, type };
    case "min":
    case "max": {
      need(2);
      // 全部が数値なら数値として、そうでなければ文字列として比べる
      const allNumber = args.every((a) => a.type === "number");
      const fn = f.fn === "min" ? "least" : "greatest";
      const list = args.map((a) => (allNumber ? num(a) : str(a)));
      return { sql: `${fn}(${list.join(", ")})`, type: allNumber ? "number" : "string" };
    }
  }
}

/** 式が参照している列名（依存の可視化・検証用）。 */
export function formulaColumns(f: FormulaDef): string[] {
  const out = new Set<string>();
  const walk = (n: FormulaDef): void => {
    switch (n.kind) {
      case "column":
        out.add(n.column);
        return;
      case "value":
        return;
      case "calc":
        walk(n.left);
        walk(n.right);
        return;
      case "concat":
        n.parts.forEach(walk);
        return;
      case "if":
        for (const b of n.branches) {
          for (const w of b.when) {
            walk(w.left);
            walk(w.right);
          }
          walk(b.then);
        }
        walk(n.else);
        return;
      case "fn":
        n.args.forEach(walk);
    }
  };
  walk(f);
  return [...out];
}

/** 式を人が読める 1 行にする（一覧・グラフのラベル用）。 */
export function describeFormula(f: FormulaDef): string {
  switch (f.kind) {
    case "column":
      return f.column;
    case "value":
      return f.value === "" ? "（空）" : f.value;
    case "calc":
      return `${describeFormula(f.left)} ${f.op} ${describeFormula(f.right)}`;
    case "concat":
      return f.parts.map(describeFormula).join(" + ");
    case "if":
      return `もし ${f.branches
        .map((b) => b.when.map((w) => describeFormula(w.left)).join("・"))
        .join(" / ")} なら…`;
    case "fn":
      return `${f.fn}(${f.args.map(describeFormula).join(", ")})`;
  }
}
