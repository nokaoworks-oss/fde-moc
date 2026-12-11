import { describe, it, expect } from "vitest";
import { applyAggregate } from "@/lib/datasets/sql-ops";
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
