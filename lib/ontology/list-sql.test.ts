import { describe, it, expect } from "vitest";
import { objectDef } from "@/lib/ontology/schema";
import { inFilter } from "@/lib/ontology/list-query";
import {
  columnValuesSql,
  dateDecadesSql,
  listCountSql,
  listRowsSql,
  numericBucketsSql,
  statsSql,
  topValuesSql,
} from "@/lib/ontology/list-sql";
import { planBuckets } from "@/lib/ontology/list-buckets";

const def = objectDef.parse({
  type: "person",
  label: "住民",
  attributes: [
    { name: "name", label: "氏名", type: "string" },
    { name: "age", label: "年齢", type: "number" },
    { name: "born", label: "生年月日", type: "date" },
  ],
});

const filter = { attribute: "name", op: "contains" as const, value: "佐伯" };

describe("行の権限は、利用者の絞り込みと混ぜない", () => {
  const required = [[{ attribute: "ward", op: "eq" as const, value: "中央" }]];

  it("権限の条件は、絞り込みとは別の括弧で and される", () => {
    const f = listRowsSql("person", def, { filters: [filter] }, required, 50);
    // type = $1 and (絞り込み) and (権限)
    expect(f.sql).toMatch(/where type = \$1 and \([\s\S]+\) and \([\s\S]+\) order by/);
    expect(f.params).toEqual(["person", "佐伯", "中央"]);
  });

  it("行の権限が空（配られていない）なら、何も見えない", () => {
    expect(listRowsSql("person", def, { filters: [] }, [], 50).sql).toContain("false");
    expect(listCountSql("person", def, [], []).sql).toContain("false");
  });

  it("権限が無ければ（全行）、権限の括弧を足さない", () => {
    const f = listRowsSql("person", def, { filters: [] }, undefined, 50);
    expect(f.params).toEqual(["person"]);
  });

  it("統計値・上位の値も同じ権限を通る", () => {
    expect(statsSql("person", def, "age", [], required).params).toEqual(["person", "中央"]);
    expect(topValuesSql("person", def, "name", [], required).params).toEqual(["person", "中央"]);
  });
});

describe("並び順", () => {
  it("指定が無ければ ID 順", () => {
    expect(listRowsSql("person", def, { filters: [] }, undefined, 50).sql).toContain("order by id limit");
  });

  it("数値型は数値として並べ、読めない・空の値は昇順でも降順でも最後", () => {
    for (const dir of ["asc", "desc"] as const) {
      const f = listRowsSql("person", def, { filters: [], sort: { attribute: "age", dir } }, undefined, 50);
      expect(f.sql).toContain(`${dir} nulls last, id`);
      expect(f.sql).toContain("try_cast");
    }
  });

  it("文字列型は日本語の並びで、空の値は最後", () => {
    const f = listRowsSql("person", def, { filters: [], sort: { attribute: "name", dir: "desc" } }, undefined, 50);
    expect(f.sql).toContain("collate ja desc, id");
    expect(f.sql).toMatch(/\(trim\(.+\) = ''\) asc/);
  });
});

describe("統計値", () => {
  it("数値型は合計・平均・中央値・最小・最大と、読めた件数を数える", () => {
    const s = statsSql("person", def, "age", [], undefined).sql;
    for (const k of ["sum(", "avg(", "median(", "min(", "max(", "as readable"]) expect(s).toContain(k);
  });

  it("日付型は最小・最大だけ（合計は意味がない）", () => {
    const s = statsSql("person", def, "born", [], undefined).sql;
    expect(s).toContain("as min");
    expect(s).not.toContain("sum(");
  });

  it("文字列型には数値の集計を出さない", () => {
    expect(statsSql("person", def, "name", [], undefined).sql).not.toContain("avg(");
  });
});

describe("統計値のグラフ用の集計", () => {
  const required = [[{ attribute: "ward", op: "eq" as const, value: "北" }]];

  it("区間の件数は、行の権限と利用者の絞り込みを別々の括弧で重ねる", () => {
    const f = numericBucketsSql("person", def, "age", [filter], required, planBuckets(3, 92, true));
    expect(f.sql).toMatch(/where type = \$1 and \([\s\S]*\) and \([\s\S]*\)[\s\S]*group by b/);
    expect(f.params[0]).toBe("person");
  });

  it("権限で何も見えない（[]）なら、区間の集計も何も数えない", () => {
    expect(numericBucketsSql("person", def, "age", [], [], planBuckets(0, 9, true)).sql).toContain("false");
  });

  it("最後の区間は最大値を含める（番号は区間数 − 1 までに丸める）", () => {
    const f = numericBucketsSql("person", def, "age", [], undefined, planBuckets(3, 92, true));
    expect(f.sql).toContain("least(");
    expect(f.sql).toContain(", 7)");
  });

  it("区間の計算が有限でなければ、SQL を作らず止める", () => {
    expect(() =>
      numericBucketsSql("person", def, "age", [], undefined, { step: Number.NaN, n: 8, integer: true, min: 0 }),
    ).toThrow();
  });

  it("年代の集計は、日付として読めない値を数えない", () => {
    const f = dateDecadesSql("person", def, "born", [], undefined);
    expect(f.sql).toContain("regexp_matches");
    expect(f.sql).toContain("0年代");
  });
});

describe("値の一覧（in）の SQL", () => {
  const required = [[{ attribute: "ward", op: "eq" as const, value: "北" }]];

  it("値は 1 つずつパラメータにして or でつなぐ（SQL に値を埋め込まない）", () => {
    const f = listCountSql("person", def, [inFilter("name", ["佐伯 久", "宮下 和彦"])], undefined);
    expect(f.params).toEqual(["person", "佐伯 久", "宮下 和彦"]);
    expect(f.sql).not.toContain("佐伯");
    expect(f.sql).toMatch(/\$2[\s\S]*or[\s\S]*\$3/);
  });

  it("空白は空の判定にする（パラメータは使わない）", () => {
    const f = listCountSql("person", def, [inFilter("name", ["", "佐伯 久"])], undefined);
    expect(f.params).toEqual(["person", "佐伯 久"]);
    expect(f.sql).toContain("= ''");
  });

  it("ほかの絞り込み・行の権限と一緒でもパラメータ番号がずれない", () => {
    const f = listRowsSql(
      "person",
      def,
      { filters: [filter, inFilter("age", ["78", "74"])] },
      required,
      10,
    );
    // 型 → 条件の入力欄の値 → 権限の値 → 値の一覧、の順
    expect(f.params).toEqual(["person", "佐伯", "北", "78", "74"]);
    const used = [...f.sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...used)).toBe(f.params.length);
    expect(f.sql).toMatch(/\(\$4|= \$4/);
  });

  it("数値型の列は、数として一致させる（007 と 7 が同じ）", () => {
    const f = listCountSql("person", def, [inFilter("age", ["7"])], undefined);
    expect(f.sql).toContain("try_cast");
  });

  it("権限で何も見えない（[]）なら、値の一覧を足しても何も数えない", () => {
    expect(listCountSql("person", def, [inFilter("name", ["佐伯 久"])], []).sql).toContain("false");
  });

  it("値の一覧の問い合わせは、権限を別の括弧で重ね、検索語も値にする", () => {
    const f = columnValuesSql("person", def, "name", [], required, "佐伯", 200);
    expect(f.sql).toMatch(/where type = \$1 and \([\s\S]*\) and \([\s\S]*\)[\s\S]*contains\(/);
    expect(f.params).toEqual(["person", "北", "佐伯"]);
    expect(f.sql).toContain("limit 201");
    expect(f.sql).not.toContain("佐伯");
  });
});
