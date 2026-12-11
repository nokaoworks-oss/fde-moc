import { describe, it, expect } from "vitest";
import { applyAggregate, applySelect, applyText } from "@/lib/datasets/sql-ops";
import type { DatasetColumn } from "@/lib/datasets/store";

const columns: DatasetColumn[] = [
  { name: "世帯番号", type: "string" },
  { name: "実施日", type: "date" },
  { name: "金額", type: "number" },
  { name: "状態", type: "string" },
];
const input = { sql: "select * from t", columns };
const agg = (fn: "min" | "max" | "sum" | "avg" | "count", column: string, name = "out") =>
  applyAggregate(input, { groupBy: ["世帯番号"], aggregations: [{ fn, column, name }] });

describe("applyAggregate の型と SQL", () => {
  it("日付の max は日付のまま返し、double に変換しない", () => {
    const r = agg("max", "実施日");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("date");
    expect(r.sql).not.toContain("double");
  });

  it("日付の min も同じ", () => {
    const r = agg("min", "実施日");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("date");
  });

  it("文字列の max も文字列のまま返す", () => {
    const r = agg("max", "状態");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("string");
    expect(r.sql).not.toContain("double");
  });

  it("数値列の max は数として扱う（従来どおり）", () => {
    const r = agg("max", "金額");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("number");
    expect(r.sql).toContain("double");
  });

  it("sum は数でないと意味がないので、日付でも数として扱う", () => {
    const r = agg("sum", "実施日");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("number");
    expect(r.sql).toContain("double");
  });

  it("avg も同じ", () => {
    const r = agg("avg", "実施日");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("number");
    expect(r.sql).toContain("double");
  });

  it("count は件数なので常に number", () => {
    const r = agg("count", "実施日");
    expect(r.columns.find((c) => c.name === "out")?.type).toBe("number");
  });

  it("集計キーの型はそのまま残る", () => {
    expect(agg("max", "実施日").columns.find((c) => c.name === "世帯番号")?.type).toBe("string");
  });
});

describe("0埋め（padStart / padEnd）", () => {
  const pad = (fn: "padStart" | "padEnd", width: string, fill = "") =>
    applyText(input, fn, "世帯番号", "整理番号", width, fill);

  it("既定の埋め文字は 0", () => {
    expect(pad("padStart", "3").sql).toContain("lpad(cast(\"世帯番号\" as varchar), 3, '0')");
  });

  it("末尾埋めは rpad", () => {
    expect(pad("padEnd", "5").sql).toContain("rpad(");
  });

  it("埋め文字を指定できる（1 文字だけ使う）", () => {
    expect(pad("padStart", "4", "xy").sql).toContain(", 'x')");
  });

  it("桁数より長い値は埋めずにそのまま通す（切り落とさない）", () => {
    // lpad は長い値を切るが、切られたことは結果から分からない
    expect(pad("padStart", "3").sql).toContain("case when length(");
    expect(pad("padStart", "3").sql).toContain(") >= 3 then ");
  });

  it("結果は文字型（007 を数値で持つと 7 に戻って埋めた意味が消える）", () => {
    expect(pad("padStart", "3").columns.find((c) => c.name === "整理番号")?.type).toBe("string");
  });

  it("桁数が空・数でないときは 1 桁として扱う（SQL を壊さない）", () => {
    expect(pad("padStart", "").sql).toContain(", 1, '0')");
    expect(pad("padStart", "あ").sql).toContain(", 1, '0')");
  });
});

describe("絞り込みは列の型で比べ方を決める", () => {
  const where = (column: string) =>
    applySelect(input, {
      columns: columns.map((c) => ({ source: c.name, name: c.name })),
      where: [{ column, op: "eq", value: "7" }],
    }).sql;

  it("文字列の列は文字列で比べる（007 と 7 は別の値）", () => {
    expect(where("世帯番号")).not.toContain("case when");
  });

  it("数値の列は数値で比べる（007 と 7 は同じ値）", () => {
    expect(where("金額")).toContain("case when");
  });
});
