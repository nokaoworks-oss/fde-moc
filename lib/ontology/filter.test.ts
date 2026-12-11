import { describe, it, expect } from "vitest";
import {
  cmp,
  compare,
  matches,
  matchesAll,
  compareSql,
  conditionsToSql,
  multiValues,
  kindOfType,
  kindLookup,
  conditionGroupsToSql,
  matchesGroups,
} from "./filter";

/**
 * 絞り込みと検証で共有する比較。
 * ここが場所によって違う意味になると、画面の件数と検証の件数が食い違って
 * どちらも信用できなくなる。境界をテストで固定しておく。
 */

describe("cmp", () => {
  it("両方が数値なら数値として比べる（文字列比較だと 9 > 10 になる）", () => {
    expect(cmp("9", "10")).toBe(1 - 2); // -1
    expect(cmp(1443500, "1443500")).toBe(0);
    expect(cmp("1,443,500", "1443500")).toBe(0); // 桁区切りは無視する
  });

  it("日付は文字列比較で前後関係が正しく出る", () => {
    expect(cmp("2026-08-31", "2026-09-01")).toBe(-1);
    expect(cmp("2026-09-01", "2026-08-31")).toBe(1);
  });

  it("片方が空なら文字列として比べる（0 と空欄を同一視しない）", () => {
    expect(cmp("", "0")).toBe(-1);
  });
});

describe("compare", () => {
  it("空・非空を判定できる（摘要の入れ忘れ検出に使う）", () => {
    expect(compare("empty", "  ", "")).toBe(true);
    expect(compare("empty", "あ", "")).toBe(false);
    expect(compare("notEmpty", "あ", "")).toBe(true);
  });

  it("負の残高を lt で拾える", () => {
    expect(compare("lt", -312756, "0")).toBe(true);
    expect(compare("lt", 120676, "0")).toBe(false);
  });

  it("contains は部分一致", () => {
    expect(compare("contains", "Wix（2026/3/9～2029/3/9）", "～")).toBe(true);
  });
});

describe("matchesAll", () => {
  const acc = { dc: "借方", balance: -312756, name: "立替金" };

  it("すべての条件に当てはまるときだけ真", () => {
    expect(matchesAll(acc, [{ attribute: "dc", value: "借方" }, { attribute: "balance", op: "lt", value: "0" }])).toBe(true);
    expect(matchesAll(acc, [{ attribute: "dc", value: "貸方" }, { attribute: "balance", op: "lt", value: "0" }])).toBe(false);
  });

  it("属性どうしを比べられる（納期 < 受注日 のような整合性）", () => {
    const order = { order_date: "2026-05-10", due_date: "2026-05-01" };
    expect(matchesAll(order, [{ attribute: "due_date", op: "lt", valueAttribute: "order_date" }])).toBe(true);
    const ok = { order_date: "2026-05-01", due_date: "2026-05-10" };
    expect(matchesAll(ok, [{ attribute: "due_date", op: "lt", valueAttribute: "order_date" }])).toBe(false);
  });

  it("条件が空なら誰でも通す（絞り込み無し）", () => {
    expect(matchesAll(acc, [])).toBe(true);
  });
});

/**
 * SQL への翻訳。JS 側（compare）と意味がずれると、画面に出る件数と
 * 実際に取れる行が食い違う。値を SQL に埋め込んでいないことも併せて固定する。
 */
describe("conditionsToSql", () => {
  const q = (c: string) => `"${c}"`;

  it("条件が空なら全件通す", () => {
    expect(conditionsToSql([], q)).toEqual({ sql: "true", params: [] });
  });

  it("値は SQL に埋め込まず、順番どおりパラメータにする", () => {
    const r = conditionsToSql(
      [
        { attribute: "row_kind", op: "eq", value: "明細" },
        { attribute: "in_use", op: "eq", value: "yes" },
      ],
      q,
    );
    expect(r.params).toEqual(["明細", "yes"]);
    expect(r.sql).toContain("$1");
    expect(r.sql).toContain("$2");
    expect(r.sql).not.toContain("明細"); // 値が式に混ざっていない
    expect(r.sql).toContain(" and ");
  });

  it("値を見ない演算子はパラメータを消費しない（番号がずれる）", () => {
    const r = conditionsToSql(
      [
        { attribute: "description", op: "empty" },
        { attribute: "in_use", op: "eq", value: "yes" },
      ],
      q,
    );
    expect(r.params).toEqual(["yes"]);
    expect(r.sql).toContain("$1"); // 2 本目が $1 になる
    expect(r.sql).not.toContain("$2");
  });

  it("大小比較は数値としても読む（cmp と同じ規則）", () => {
    const r = conditionsToSql([{ attribute: "amount", op: "gt", value: "9" }], q);
    expect(r.sql).toContain("try_cast");
    expect(r.sql).toContain("case when");
  });

  it("別の列との比較は列名を引用し、パラメータを使わない", () => {
    const r = conditionsToSql(
      [{ attribute: "due", op: "lt", valueAttribute: "ordered" }],
      q,
    );
    expect(r.params).toEqual([]);
    expect(r.sql).toContain('"ordered"');
  });

  it("パラメータ番号の開始位置をずらせる（他の条件と併用するため）", () => {
    const r = conditionsToSql([{ attribute: "in_use", op: "eq", value: "yes" }], q, 3);
    expect(r.sql).toContain("$4");
  });
});

/**
 * OR（いずれかに当てはまる）。
 *
 * OR が無いと「A または B」を出すのに、アプリやルールを 2 つ作って足し合わせるしかない。
 * JS と SQL の両方に入れ、意味がずれないようにする ―― 片方だけ直すと
 * 画面の件数と実際に取れる行が食い違う。
 */
describe("つなぎ方（すべて／いずれか）", () => {
  const q = (c: string) => `"${c}"`;
  const attrs = { dc: "借方", balance: "-800", memo: "" };

  it("既定はすべて（AND）", () => {
    expect(
      matches(attrs, [
        { attribute: "dc", op: "eq", value: "借方" },
        { attribute: "balance", op: "gt", value: "0" },
      ]),
    ).toBe(false);
  });

  it("いずれか（OR）なら 1 つ当てはまれば真", () => {
    expect(
      matches(
        attrs,
        [
          { attribute: "dc", op: "eq", value: "借方" },
          { attribute: "balance", op: "gt", value: "0" },
        ],
        "any",
      ),
    ).toBe(true);
  });

  it("いずれかでも、どれも当てはまらなければ偽", () => {
    expect(
      matches(
        attrs,
        [
          { attribute: "dc", op: "eq", value: "貸方" },
          { attribute: "balance", op: "gt", value: "0" },
        ],
        "any",
      ),
    ).toBe(false);
  });

  it("条件が空ならどちらでも真（絞り込み無し）", () => {
    expect(matches(attrs, [], "any")).toBe(true);
    expect(matches(attrs, [], "all")).toBe(true);
  });

  it("SQL 側も同じつなぎ方になる", () => {
    const conds = [
      { attribute: "dc", op: "eq" as const, value: "借方" },
      { attribute: "dc", op: "eq" as const, value: "貸方" },
    ];
    expect(conditionsToSql(conds, q).sql).toContain(" and ");
    expect(conditionsToSql(conds, q, 0, "any").sql).toContain(" or ");
  });

  it("いずれかでもパラメータの番号は順に振る", () => {
    const r = conditionsToSql(
      [
        { attribute: "a", op: "eq", value: "1" },
        { attribute: "b", op: "notEmpty" },
        { attribute: "c", op: "eq", value: "2" },
      ],
      q,
      0,
      "any",
    );
    expect(r.params).toEqual(["1", "2"]);
    expect(r.sql).toContain("$1");
    expect(r.sql).toContain("$2");
  });
});

/** 派生データセットには計算結果の数値列もある。文字列前提のまま比べると型で落ちる。 */
describe("compareSql", () => {
  it("左右を文字列に揃えてから読み替える（数値列でも落ちない）", () => {
    expect(compareSql('"n"', "'3'", "gt")).toContain("cast(");
  });

  it("空かどうかの判定は右辺を使わない", () => {
    expect(compareSql('"memo"', "", "empty")).toContain("= ''");
  });
});

describe("includes（複数値のセル）", () => {
  const attrs = { area: "中央;港;西" };

  it("1 つの値として入っていれば当たる", () => {
    expect(matches(attrs, [{ attribute: "area", op: "includes", value: "港" }])).toBe(true);
  });

  it("前方一致では当たらない（中央 が 中央区 に当たらない）", () => {
    expect(
      matches({ area: "中央区;港" }, [{ attribute: "area", op: "includes", value: "中央" }]),
    ).toBe(false);
    expect(
      matches({ area: "中央区;港" }, [{ attribute: "area", op: "includes", value: "中央区" }]),
    ).toBe(true);
  });

  it("contains との違いがはっきり出る", () => {
    const c = [{ attribute: "area", op: "contains" as const, value: "中央" }];
    expect(matches({ area: "中央区" }, c)).toBe(true); // 当たってしまう
    expect(
      matches({ area: "中央区" }, [{ attribute: "area", op: "includes", value: "中央" }]),
    ).toBe(false); // 当たらない
  });

  it("空のセルには当たらない", () => {
    expect(matches({ area: "" }, [{ attribute: "area", op: "includes", value: "港" }])).toBe(
      false,
    );
  });

  it("前後の空白は無視する", () => {
    expect(
      matches({ area: "中央; 港 ;西" }, [{ attribute: "area", op: "includes", value: "港" }]),
    ).toBe(true);
  });

  it("SQL も同じ意味になる（区切りで囲ってから探す）", () => {
    const r = conditionsToSql([{ attribute: "area", op: "includes", value: "中央" }], (c) => `"${c}"`);
    expect(r.sql).toContain("';'");
    expect(r.params).toEqual(["中央"]);
  });
});

describe("multiValues", () => {
  it("区切って空を落とす", () => {
    expect(multiValues("a;b;;c")).toEqual(["a", "b", "c"]);
    expect(multiValues("")).toEqual([]);
    expect(multiValues(null)).toEqual([]);
  });
});

describe("eq / ne を大小比較と同じ尺度で判定する", () => {
  it("計算列の 0 が \"0.0\" と出ても eq \"0\" に当たる", () => {
    expect(compare("eq", "0.0", "0")).toBe(true);
    expect(compare("ne", "0.0", "0")).toBe(false);
  });

  it("同じ列・同じ値なら eq と gte で食い違わない", () => {
    expect(compare("eq", "0.0", "0")).toBe(compare("gte", "0.0", "0"));
  });

  it("桁区切りのある数も一致する", () => {
    expect(compare("eq", "1,000", "1000")).toBe(true);
  });

  it("前後の空白は無視する", () => {
    expect(compare("eq", " 交付済 ", "交付済")).toBe(true);
  });

  it("数として読めない値は、これまでどおり文字列で比べる", () => {
    expect(compare("eq", "交付済", "交付済")).toBe(true);
    expect(compare("eq", "交付済", "未交付")).toBe(false);
    expect(compare("ne", "交付済", "未交付")).toBe(true);
  });

  it("空どうしは一致する", () => {
    expect(compare("eq", "", "")).toBe(true);
    expect(compare("eq", null, "")).toBe(true);
  });
});

describe("比べ方を型で決める（007 と 7）", () => {
  it("数値型なら 007 と 7 は等しい", () => {
    expect(compare("eq", "007", "7", "number")).toBe(true);
    expect(compare("ne", "007", "7", "number")).toBe(false);
  });

  it("文字型なら 007 と 7 は別の値", () => {
    expect(compare("eq", "007", "7", "text")).toBe(false);
    expect(compare("ne", "007", "7", "text")).toBe(true);
  });

  it("文字型では 0埋めした値を 0埋めした値で絞り込める", () => {
    expect(compare("eq", "007", "007", "text")).toBe(true);
    expect(compare("eq", "0768", "768", "text")).toBe(false);
  });

  it("数値型の計算列は 0.0 と 0 が等しいまま", () => {
    expect(compare("eq", "0.0", "0", "number")).toBe(true);
  });

  it("日付は文字型として比べる（前後関係は文字列で正しく出る）", () => {
    expect(compare("eq", "2026-12-11", "2026-12-11", "text")).toBe(true);
    expect(compare("lt", "2026-12-11", "2026-12-12", "text")).toBe(true);
    expect(compare("gte", "2026-12-12", "2026-12-11", "text")).toBe(true);
  });

  it("数値型に数でない値が入っていたら文字列で比べる（NaN で順序を崩さない）", () => {
    expect(compare("eq", "未定", "未定", "number")).toBe(true);
    expect(compare("lt", "あ", "い", "number")).toBe(true);
  });

  it("型が分からないときは値から推し量る（従来の規則）", () => {
    expect(compare("eq", "007", "7")).toBe(true);
    expect(cmp("007", "7")).toBe(0);
    expect(cmp("007", "7", "text")).not.toBe(0);
  });

  it("型 → 比べ方は、数値型だけが数値", () => {
    expect(kindOfType("number")).toBe("number");
    expect(kindOfType("string")).toBe("text");
    expect(kindOfType("date")).toBe("text");
    expect(kindOfType("enum")).toBe("text");
    expect(kindOfType("boolean")).toBe("text");
    expect(kindOfType(undefined)).toBeUndefined();
  });

  it("属性の並びから引き当てを作れる（知らない名前は undefined）", () => {
    const kindOf = kindLookup([
      { name: "金額", type: "number" },
      { name: "整理番号", type: "string" },
    ]);
    expect(kindOf("金額")).toBe("number");
    expect(kindOf("整理番号")).toBe("text");
    expect(kindOf("無い列")).toBeUndefined();
  });

  it("matchesAll は属性の型に従う（同じ値でも型で結果が変わる）", () => {
    const row = { 整理番号: "007", 金額: "007" };
    const kindOf = kindLookup([
      { name: "整理番号", type: "string" },
      { name: "金額", type: "number" },
    ]);
    expect(matchesAll(row, [{ attribute: "整理番号", op: "eq", value: "7" }], kindOf)).toBe(false);
    expect(matchesAll(row, [{ attribute: "金額", op: "eq", value: "7" }], kindOf)).toBe(true);
  });

  it("SQL も同じ分岐になる（文字型は数値の場合分けを通さない）", () => {
    const text = compareSql('"a"', "$1", "eq", "text");
    expect(text).not.toContain("case when");
    expect(text).toContain("trim(");
    expect(compareSql('"a"', "$1", "eq", "number")).toContain("case when");
    expect(compareSql('"a"', "$1", "eq")).toContain("case when");
  });

  it("conditionsToSql は列ごとに比べ方を引く", () => {
    const kindOf = kindLookup([
      { name: "整理番号", type: "string" },
      { name: "金額", type: "number" },
    ]);
    const { sql } = conditionsToSql(
      [
        { attribute: "整理番号", op: "eq", value: "007" },
        { attribute: "金額", op: "gte", value: "1000" },
      ],
      (c) => `"${c}"`,
      0,
      "all",
      kindOf,
    );
    const parts = sql.split(" and ");
    expect(parts[0]).not.toContain("case when"); // 文字型
    expect(parts[1]).toContain("case when"); // 数値型
  });
});

describe("条件のまとまり（or of and）", () => {
  const groups = [
    [{ attribute: "地区", value: "東" }, { attribute: "区分", value: "要支援" }],
    [{ attribute: "地区", value: "西" }],
  ];

  it("どれかのまとまりに全部当てはまれば通る", () => {
    expect(matchesGroups({ 地区: "東", 区分: "要支援" }, groups)).toBe(true);
    expect(matchesGroups({ 地区: "西", 区分: "なし" }, groups)).toBe(true);
  });

  it("まとまりの中は and なので、片方だけでは通らない", () => {
    expect(matchesGroups({ 地区: "東", 区分: "なし" }, groups)).toBe(false);
  });

  it("どれにも当てはまらなければ通らない", () => {
    expect(matchesGroups({ 地区: "南" }, groups)).toBe(false);
  });

  it("まとまりが 0 個は false（配られていないを全部見えるにしない）", () => {
    expect(matchesGroups({ 地区: "東" }, [])).toBe(false);
    expect(conditionGroupsToSql([], (c) => `"${c}"`).sql).toBe("false");
  });

  it("SQL も同じ形で、パラメータの番号が続く", () => {
    const f = conditionGroupsToSql(groups, (c) => `"${c}"`, 0);
    expect(f.params).toEqual(["東", "要支援", "西"]);
    expect(f.sql).toContain(" or ");
    expect(f.sql).toContain("$1");
    expect(f.sql).toContain("$3");
  });

  it("offset を渡すと番号がずれる（他の条件と併せて使える）", () => {
    const f = conditionGroupsToSql([[{ attribute: "a", value: "x" }]], (c) => `"${c}"`, 5);
    expect(f.sql).toContain("$6");
  });
});
