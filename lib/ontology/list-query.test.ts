import { describe, it, expect } from "vitest";
import { objectDef } from "@/lib/ontology/schema";
import {
  BLANK,
  filterText,
  inFilter,
  inValuesOf,
  listHref,
  opsFor,
  parseListQuery,
  withFilter,
  withSort,
  withStat,
  withoutFilter,
} from "@/lib/ontology/list-query";

const def = objectDef.parse({
  type: "person",
  label: "住民",
  attributes: [
    { name: "name", label: "氏名", type: "string" },
    { name: "age", label: "年齢", type: "number" },
    { name: "born", label: "生年月日", type: "date" },
    { name: "sex", label: "性別", type: "enum", options: ["男", "女"] },
  ],
});

describe("一覧の指定を URL から読む", () => {
  it("並び替え・絞り込み・統計値を読む", () => {
    const { query, problems } = parseListQuery(
      { sort: "age", dir: "desc", f: ["age:gte:65", "name:contains:佐伯"], stat: "age" },
      def,
    );
    expect(problems).toEqual([]);
    expect(query.sort).toEqual({ attribute: "age", dir: "desc" });
    expect(query.filters).toEqual([
      { attribute: "age", op: "gte", value: "65" },
      { attribute: "name", op: "contains", value: "佐伯" },
    ]);
    expect(query.stat).toBe("age");
  });

  it("f が 1 つだけでも読める（配列でない）", () => {
    expect(parseListQuery({ f: "name:eq:A" }, def).query.filters).toHaveLength(1);
  });

  it("値に : が入っていてもよい（最初の 2 つまでが列と演算子）", () => {
    const { query } = parseListQuery({ f: "name:eq:a:b:c" }, def);
    expect(query.filters[0].value).toBe("a:b:c");
  });

  it("値のいらない演算子は、値が空でも通る", () => {
    const { query, problems } = parseListQuery({ f: "name:empty:" }, def);
    expect(problems).toEqual([]);
    expect(query.filters[0].op).toBe("empty");
  });

  it("読めなかったものは黙って捨てず、挙げる", () => {
    const { query, problems } = parseListQuery(
      {
        sort: "nope",
        stat: "nope",
        f: ["nope:eq:1", "age:between:1", "age:gte:", "name:eq"],
      },
      def,
    );
    expect(query.sort).toBeUndefined();
    expect(query.stat).toBeUndefined();
    expect(query.filters).toEqual([]);
    expect(problems).toHaveLength(6);
  });

  it("大小で比べられるのは数値型だけ（文字列に gt を許さない）", () => {
    expect(opsFor("number")).toContain("gt");
    expect(opsFor("string")).not.toContain("gt");
    expect(opsFor("date")).not.toContain("gt");
    const { query, problems } = parseListQuery({ f: "name:gt:A" }, def);
    expect(query.filters).toEqual([]);
    expect(problems).toHaveLength(1);
  });

  it("文字列でない入力でも落ちない", () => {
    const { query, problems } = parseListQuery({ dir: "sideways", sort: ["a"] }, def);
    expect(query.filters).toEqual([]);
    expect(problems).toHaveLength(1);
  });
});

describe("指定を URL にする", () => {
  it("書き出して読み直すと同じになる", () => {
    let q = withSort({ filters: [] }, "age", "desc");
    q = withFilter(q, { attribute: "name", op: "contains", value: "a:b & c=d" });
    q = withFilter(q, { attribute: "age", op: "gte", value: "65" });
    q = withStat(q, "age");
    const url = new URL(listHref("person", q), "http://x");
    const raw = {
      sort: url.searchParams.get("sort") ?? undefined,
      dir: url.searchParams.get("dir") ?? undefined,
      f: url.searchParams.getAll("f"),
      stat: url.searchParams.get("stat") ?? undefined,
    };
    expect(url.searchParams.get("type")).toBe("person");
    expect(parseListQuery(raw, def)).toEqual({ query: q, problems: [] });
  });

  it("指定を変えても rows は引き継がない（先頭の件数に戻る）", () => {
    expect(listHref("person", { filters: [] })).not.toContain("rows");
  });

  it("絞り込みを 1 つだけ外せる", () => {
    const q = {
      filters: [
        { attribute: "age", op: "gte" as const, value: "1" },
        { attribute: "name", op: "eq" as const, value: "A" },
      ],
    };
    expect(withoutFilter(q, 0).filters).toEqual([q.filters[1]]);
  });
});

describe("人に見せる文言", () => {
  it("選択肢のある列は、値でなく表示名を出す", () => {
    expect(filterText({ attribute: "age", op: "gte", value: "65" }, def)).toBe("年齢 以上 65");
    expect(filterText({ attribute: "name", op: "empty", value: "" }, def)).toBe("氏名 が空");
  });
});

describe("値の一覧から選ぶ絞り込み（in）", () => {
  const person = objectDef.parse({
    type: "person",
    label: "住民",
    attributes: [
      { name: "sex", label: "性別", type: "string" },
      { name: "age", label: "年齢", type: "number" },
    ],
  });

  it("値の一覧は URL に往復できる（: や引用符を含む値でも）", () => {
    const q = { filters: [inFilter("sex", ["男", "a:b", 'x"y', BLANK])] };
    const href = listHref("person", q);
    const sp = Object.fromEntries(new URL(href, "http://x").searchParams) as Record<string, string>;
    const { query, problems } = parseListQuery({ f: sp.f }, person);
    expect(problems).toEqual([]);
    expect(inValuesOf(query, "sex")).toEqual(["男", "a:b", 'x"y', BLANK]);
  });

  it("数値の列でも選べる（演算子の一覧には出ないが、一覧から選ぶのは別）", () => {
    const { query, problems } = parseListQuery({ f: 'age:in:["78","74"]' }, person);
    expect(problems).toEqual([]);
    expect(query.filters).toHaveLength(1);
  });

  it("読めない・空の一覧は、黙って捨てずに挙げる", () => {
    for (const f of ["sex:in:oops", "sex:in:[]", "sex:in:[1,2]", 'sex:in:{"a":1}']) {
      const { query, problems } = parseListQuery({ f }, person);
      expect(query.filters).toEqual([]);
      expect(problems.length).toBe(1);
    }
  });

  it("人に見せる文は、3 件までと「ほか N 件」・空白は (空白)", () => {
    expect(filterText(inFilter("sex", ["男", "女"]), person)).toBe("性別 のいずれか: 男, 女");
    expect(filterText(inFilter("sex", ["a", "b", "c", "d", "e"]), person)).toBe(
      "性別 のいずれか: a, b, c ほか 2 件",
    );
    expect(filterText(inFilter("sex", [BLANK]), person)).toContain("(空白)");
  });
});
