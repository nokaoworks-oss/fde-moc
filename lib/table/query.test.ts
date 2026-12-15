import { describe, expect, it } from "vitest";
import { applyListQuery, columnValues, localColumnStats } from "./query";
import { inFilter } from "@/lib/ontology/list-query";

const columns = [
  { name: "name", label: "氏名", type: "string" as const },
  { name: "age", label: "年齢", type: "number" as const },
];
const rows = [
  { name: "佐伯", age: "78" },
  { name: "宮下", age: "9" },
  { name: "岩城", age: "" },
  { name: "向井", age: "61" },
];

describe("手元の行への並び替え・絞り込み", () => {
  it("数値型は数として並べる（9 は 61 より小さい）。空は最後", () => {
    const asc = applyListQuery(rows, columns, { filters: [], sort: { attribute: "age", dir: "asc" } });
    expect(asc.map((r) => r.name)).toEqual(["宮下", "向井", "佐伯", "岩城"]);
    const desc = applyListQuery(rows, columns, { filters: [], sort: { attribute: "age", dir: "desc" } });
    expect(desc.map((r) => r.name)).toEqual(["佐伯", "向井", "宮下", "岩城"]);
  });

  it("条件と値の一覧で絞る（すべて and）", () => {
    const q = {
      filters: [
        { attribute: "age", op: "gte" as const, value: "10" },
        { attribute: "name", op: "contains" as const, value: "井" },
      ],
    };
    expect(applyListQuery(rows, columns, q).map((r) => r.name)).toEqual(["向井"]);
    expect(
      applyListQuery(rows, columns, { filters: [inFilter("age", ["", "9"])] }).map((r) => r.name),
    ).toEqual(["宮下", "岩城"]);
  });

  it("選択肢は、ほかの列の絞り込みを反映し、空白を含めて数える", () => {
    const r = columnValues(rows, columns, "age", [{ attribute: "name", op: "ne", value: "佐伯" }], "");
    expect(r.values.map((v) => v.value).sort()).toEqual(["", "61", "9"]);
    expect(columnValues(rows, columns, "name", [], "井").values).toEqual([{ value: "向井", count: 1 }]);
  });
});

describe("手元の行の統計値", () => {
  it("数値は桁区切りを外して読み、読めない値は集計に入れず件数だけ数える", () => {
    const r = [{ v: "1,000" }, { v: "20" }, { v: "x" }, { v: "" }];
    const s = localColumnStats(r, { name: "v", label: "v", type: "number" });
    expect([s.n, s.filled, s.readable]).toEqual([4, 3, 2]);
    expect([s.sum, s.min, s.max, s.median]).toEqual([1020, 20, 1000, 510]);
  });

  it("文字は多い順の上位と値の種類数。日付は年代ごと", () => {
    const t = localColumnStats(
      [{ v: "a" }, { v: "b" }, { v: "a" }, { v: "" }],
      { name: "v", label: "v", type: "string" },
    );
    expect(t.top).toEqual([{ value: "a", count: 2 }, { value: "b", count: 1 }]);
    expect(t.kinds).toBe(2);
    const d = localColumnStats(
      [{ v: "1936-12-03" }, { v: "1938-01-01" }, { v: "1976-01-30" }],
      { name: "v", label: "v", type: "date" },
    );
    expect(d.chart?.data).toEqual([{ key: "1930年代", value: 2 }, { key: "1970年代", value: 1 }]);
    expect([d.min, d.max]).toEqual(["1936-12-03", "1976-01-30"]);
  });
});

