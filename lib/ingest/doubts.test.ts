import { describe, it, expect } from "vitest";
import { columnDoubt, tableDoubts } from "./doubts";
import { inferColumns } from "./table";
import type { TableColumn } from "./table";

/**
 * 型の疑義。**取り込みは一度きりなので、取り違えた型は後から気づけない。**
 * 挙げられないことが一番まずい失敗なので、実際に踏んだ形を並べてある。
 */

const col = (name: string, type: TableColumn["type"], compatible?: TableColumn["compatibleTypes"]): TableColumn => ({
  name,
  type,
  compatibleTypes: compatible ?? ["string", "enum", "number"],
});

describe("columnDoubt", () => {
  it("値が 1 つも無い列は、根拠が無いので聞く", () => {
    const d = columnDoubt(col("備考", "string"), ["", "   ", null, undefined]);
    expect(d?.reason).toBe("empty");
    expect(d?.examples).toEqual([]);
  });

  it("先頭 0 の数字を数値と推定したら聞く（007 → 7 で桁が変わる）", () => {
    const d = columnDoubt(col("整理番号", "number"), ["007", "012", "123"]);
    expect(d?.reason).toBe("leadingZero");
    expect(d?.examples).toEqual(["007", "012"]);
    expect(d?.message).toContain("2 件");
  });

  it("8 桁の数字が全部日付として読めるなら聞く（YYYYMMDD）", () => {
    const d = columnDoubt(col("申請日", "number"), ["20260101", "20261231"]);
    expect(d?.reason).toBe("ymdNumber");
    // この形のままでは日付型にできない（DuckDB が読めない）ことを伝える
    expect(d?.hint).toContain("日付型にできません");
  });

  it("8 桁でも実在しない日付なら聞かない（ただの 8 桁の数）", () => {
    expect(columnDoubt(col("連番", "number"), ["20261345", "20260230"])).toBeNull();
  });

  it("先頭 0 のほうを先に聞く（0 が落ちるほうが取り返せない）", () => {
    const d = columnDoubt(col("日付", "number"), ["02260101", "20261231"]);
    expect(d?.reason).toBe("leadingZero");
  });

  it("ほとんど数値なのに文字列になった列は聞く", () => {
    const vals = [...Array(19).fill("1000"), "不明"];
    const d = columnDoubt(col("金額", "string"), vals);
    expect(d?.reason).toBe("mostlyNumber");
    expect(d?.examples).toEqual(["不明"]);
    expect(d?.message).toContain("95%");
  });

  it("数値でない値が多い列は聞かない（ふつうの文字列）", () => {
    const vals = [...Array(5).fill("1000"), ...Array(5).fill("未定")];
    expect(columnDoubt(col("状態", "string"), vals)).toBeNull();
  });

  it("ふつうの数値列・文字列列は聞かない（全列に聞くと誰も読まない）", () => {
    expect(columnDoubt(col("金額", "number"), ["1000", "2000", "-500"])).toBeNull();
    expect(columnDoubt(col("氏名", "string"), ["佐伯 久", "新田 聡"])).toBeNull();
  });

  it("選べる型は互換のあるものだけ（入らない型を出さない）", () => {
    const d = columnDoubt(col("整理番号", "number", ["string", "enum", "number"]), ["007"]);
    expect(d?.choices).toEqual(["string", "enum", "number"]);
  });
});

describe("tableDoubts（取り込みの推定と合わせて）", () => {
  it("電話番号は日付にならず、整理番号だけが疑義として挙がる", () => {
    const table = {
      columns: ["整理番号", "電話番号", "氏名"],
      rows: [
        { 整理番号: "007", 電話番号: "0768-20-1000", 氏名: "佐伯 久" },
        { 整理番号: "012", 電話番号: "0768-20-1001", 氏名: "新田 聡" },
      ],
    };
    const columns = inferColumns(table);
    expect(columns.find((c) => c.name === "電話番号")?.type).toBe("string");
    const doubts = tableDoubts(table, columns);
    expect(doubts.map((d) => d.column)).toEqual(["整理番号"]);
    expect(doubts[0].reason).toBe("leadingZero");
  });

  it("疑義が無い表では空（確認を求めない）", () => {
    const table = {
      columns: ["金額", "氏名"],
      rows: [{ 金額: "1000", 氏名: "佐伯 久" }, { 金額: "2000", 氏名: "新田 聡" }],
    };
    expect(tableDoubts(table, inferColumns(table))).toEqual([]);
  });
});
