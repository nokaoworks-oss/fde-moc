import { describe, it, expect } from "vitest";
import { compileFormula, formulaColumns, FormulaError } from "./formula";
import type { FormulaDef } from "@/lib/ontology/schema";

/**
 * 計算列の式。
 *
 * ここは「生の SQL を定義に置かない」ための関門。緩めると、
 *  - 保存された定義から任意の SQL が実行される穴が戻る
 *  - 列がすべて VARCHAR 保持なので、数値の読み替えを忘れた足し算が文字列連結になる
 * のどちらかが必ず起きる。
 */

const COLS = ["debit", "credit", "rate", "entry_date", "due_date", "account_code", "dc"];
const col = (column: string): FormulaDef => ({ kind: "column", column });
const val = (value: string): FormulaDef => ({ kind: "value", value });
const sqlOf = (f: FormulaDef) => compileFormula(f, COLS).sql;

describe("列と値", () => {
  it("入力に無い列はその場で失敗する（保存できてしまうと再計算まで気づけない）", () => {
    expect(() => compileFormula(col("存在しない"), COLS)).toThrow(FormulaError);
  });

  it("値は必ずリテラル化する（式に素で埋め込まない）", () => {
    expect(sqlOf(val("O'Brien"))).toBe("'O''Brien'");
  });

  it("値は数値として読めるかで型が決まる", () => {
    expect(compileFormula(val("100"), COLS).type).toBe("number");
    expect(compileFormula(val("一致"), COLS).type).toBe("string");
  });
});

describe("四則演算", () => {
  const plus: FormulaDef = { kind: "calc", op: "+", left: col("debit"), right: col("credit") };

  it("VARCHAR 列でも数値として足す（文字列連結にしない）", () => {
    const sql = sqlOf(plus);
    expect(sql).toContain("try_cast");
    expect(sql).toContain(" + ");
    expect(compileFormula(plus, COLS).type).toBe("number");
  });

  it("読めない値は 0 とみなす（空欄で式全体が消えない）", () => {
    expect(sqlOf(plus)).toContain("coalesce(");
  });

  it("0 で割っても落ちない（結果は空になる）", () => {
    expect(sqlOf({ kind: "calc", op: "/", left: col("debit"), right: col("rate") })).toContain(
      "nullif(",
    );
    expect(sqlOf({ kind: "calc", op: "//", left: col("debit"), right: col("rate") })).toContain(
      "nullif(",
    );
  });

  it("整数の割り算は整数で行う", () => {
    expect(sqlOf({ kind: "calc", op: "//", left: col("debit"), right: col("rate") })).toContain(
      "as bigint",
    );
  });
});

describe("場合分け", () => {
  const f: FormulaDef = {
    kind: "if",
    branches: [{ when: [{ left: col("rate"), op: "eq", right: val("0") }], then: val("0") }],
    else: { kind: "calc", op: "-", left: col("debit"), right: col("credit") },
  };

  it("case when になる", () => {
    expect(sqlOf(f)).toMatch(/^\(case when .* then .* else .* end\)$/);
  });

  it("枝が全部数値なら数値のまま", () => {
    expect(compileFormula(f, COLS).type).toBe("number");
  });

  it("列をそのまま置いた枝は文字扱い（列は VARCHAR 保持なので計算に使って初めて数値になる）", () => {
    const bare: FormulaDef = { ...f, else: col("debit") };
    expect(compileFormula(bare, COLS).type).toBe("string");
  });

  it("枝に文字が混ざれば文字に寄せる（DuckDB の型合わせ任せで落とさない）", () => {
    const mixed: FormulaDef = {
      kind: "if",
      branches: [{ when: [{ left: col("dc"), op: "eq", right: val("貸方") }], then: val("一致") }],
      else: val("0"),
    };
    const c = compileFormula(mixed, COLS);
    expect(c.type).toBe("string");
    expect(c.sql).toContain("as varchar");
  });

  it("値を見ない演算子（空欄）でも組み立てられる", () => {
    const f2: FormulaDef = {
      kind: "if",
      branches: [
        { when: [{ left: col("dc"), op: "empty", right: val("") }], then: val("未設定") },
      ],
      else: col("dc"),
    };
    expect(sqlOf(f2)).toContain("= ''");
  });

  it("条件が複数ならすべてに当てはまるとき（AND）", () => {
    const f3: FormulaDef = {
      kind: "if",
      branches: [
        {
          when: [
            { left: col("dc"), op: "eq", right: val("借方") },
            { left: col("debit"), op: "gt", right: val("0") },
          ],
          then: val("1"),
        },
      ],
      else: val("0"),
    };
    expect(sqlOf(f3)).toContain(" and ");
  });
});

describe("関数", () => {
  it("日付は日付として読んでから取り出す", () => {
    expect(sqlOf({ kind: "fn", fn: "month", args: [col("entry_date")] })).toBe(
      'month(try_cast("entry_date" as date))',
    );
  });

  it("年月は YYYY-MM", () => {
    expect(sqlOf({ kind: "fn", fn: "yearMonth", args: [col("entry_date")] })).toContain("%Y-%m");
  });

  it("日数差は 2 つの日付が要る", () => {
    expect(() => compileFormula({ kind: "fn", fn: "dateDiffDays", args: [col("due_date")] }, COLS)).toThrow(
      FormulaError,
    );
  });

  it("大きいほう・小さいほうは、全部数値なら数値で比べる", () => {
    const f: FormulaDef = { kind: "fn", fn: "max", args: [col("debit"), val("2026")] };
    // 列は VARCHAR 保持なので型は string 扱い → 文字列比較に倒れる
    expect(compileFormula(f, COLS).sql).toContain("greatest(");
  });
});

describe("文字の連結", () => {
  it("数値列を混ぜても連結できる", () => {
    const f: FormulaDef = {
      kind: "concat",
      parts: [col("account_code"), val("-"), col("dc")],
    };
    const c = compileFormula(f, COLS);
    expect(c.type).toBe("string");
    expect(c.sql).toContain("concat(");
  });
});

describe("formulaColumns", () => {
  it("入れ子の奥にある列も拾う", () => {
    const f: FormulaDef = {
      kind: "if",
      branches: [
        {
          when: [{ left: col("dc"), op: "eq", right: val("貸方") }],
          then: { kind: "calc", op: "-", left: col("credit"), right: col("debit") },
        },
      ],
      else: { kind: "fn", fn: "year", args: [col("entry_date")] },
    };
    expect(formulaColumns(f).sort()).toEqual(["credit", "dc", "debit", "entry_date"]);
  });
});
