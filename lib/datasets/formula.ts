import { asNum, asStr, compareSql } from "@/lib/ontology/filter";
import type { AttributeType, FormulaDef } from "@/lib/ontology/schema";

export type FormulaType = Extract<AttributeType, "string" | "number">;

export type Compiled = { sql: string; type: FormulaType };

const lit = (s: string) => `'${String(s).replace(/'/g, "''")}'`;
const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

const num = (c: Compiled) => (c.type === "number" ? c.sql : `coalesce(${asNum(c.sql)}, 0)`);
const str = (c: Compiled) => asStr(`cast(${c.sql} as varchar)`);
const cmpArg = (c: Compiled) => (c.type === "number" ? `cast(${c.sql} as varchar)` : c.sql);
const date = (e: string) => `try_cast(${e} as date)`;

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormulaError";
  }
}

const NUMERIC_FNS = new Set(["year", "month", "day", "dateDiffDays", "round", "abs", "length"]);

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
      const allNumber = args.every((a) => a.type === "number");
      const fn = f.fn === "min" ? "least" : "greatest";
      const list = args.map((a) => (allNumber ? num(a) : str(a)));
      return { sql: `${fn}(${list.join(", ")})`, type: allNumber ? "number" : "string" };
    }
  }
}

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
