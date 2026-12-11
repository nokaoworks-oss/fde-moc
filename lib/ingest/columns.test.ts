import { describe, it, expect } from "vitest";
import {
  matchColumns,
  applyOverrides,
  applyMapping,
  normalizeName,
  unknownColumns,
  typeViolations,
  describeViolations,
} from "./columns";

/**
 * 再取込の列対応。
 *
 * 「順番で割り当てる」を残したまま列が 1 本増えると、金額が摘要欄に入ったまま
 * 取り込みが成功する。ここが緩むと、黙って壊れる経路が戻ってくる。
 */

const DS = ["伝票番号", "日付", "科目", "金額", "摘要"];

describe("matchColumns", () => {
  it("並び順が違っても名前で対応づける", () => {
    const m = matchColumns(DS, ["摘要", "金額", "科目", "日付", "伝票番号"]);
    expect(m.missing).toEqual([]);
    expect(m.pairs.map((p) => p.from)).toEqual(DS);
  });

  it("列が増えていても、要る列が揃っていれば対応づく", () => {
    const m = matchColumns(DS, ["伝票番号", "日付", "部門", "科目", "金額", "摘要"]);
    expect(m.missing).toEqual([]);
    expect(m.extra).toEqual(["部門"]);
    expect(m.pairs.find((p) => p.column === "金額")?.from).toBe("金額");
  });

  it("列が足りなければ missing に出る（順番に倒さない）", () => {
    const m = matchColumns(DS, ["伝票番号", "日付", "科目", "金額"]);
    expect(m.missing).toEqual(["摘要"]);
  });

  it("全角・空白・大文字小文字の違いは吸収する", () => {
    const m = matchColumns(["ID", "金額"], ["ｉｄ", "金 額"]);
    expect(m.missing).toEqual([]);
    expect(m.pairs.map((p) => p.from)).toEqual(["ｉｄ", "金 額"]);
  });

  it("名前がまったく合わなければ全部 missing（件数が同じでも順番で埋めない）", () => {
    const m = matchColumns(["a", "b"], ["x", "y"]);
    expect(m.missing).toEqual(["a", "b"]);
    expect(m.extra).toEqual(["x", "y"]);
  });

  it("正規化すると同名になる列が2つあるときは先頭を使う（決定的にする）", () => {
    const m = matchColumns(["金額"], ["金額", "金 額"]);
    expect(m.pairs[0].from).toBe("金額");
    expect(m.extra).toEqual(["金 額"]);
  });
});

describe("applyOverrides", () => {
  it("人が指定した対応で missing が埋まる", () => {
    const src = ["No", "Date", "Acct", "Amount", "Memo"];
    const base = matchColumns(DS, src);
    expect(base.missing).toHaveLength(5);
    const m = applyOverrides(base, src, {
      伝票番号: "No",
      日付: "Date",
      科目: "Acct",
      金額: "Amount",
      摘要: "Memo",
    });
    expect(m.missing).toEqual([]);
    expect(m.extra).toEqual([]);
  });

  it("存在しないファイル列を指定しても対応なしのまま（読ませない）", () => {
    const src = ["No"];
    const m = applyOverrides(matchColumns(["伝票番号"], src), src, { 伝票番号: "存在しない" });
    expect(m.missing).toEqual(["伝票番号"]);
  });

  it("空文字の指定は「対応なし」（列をわざと空にできる）", () => {
    const src = ["摘要"];
    const m = applyOverrides(matchColumns(["摘要"], src), src, { 摘要: "" });
    expect(m.missing).toEqual(["摘要"]);
  });
});

describe("applyMapping", () => {
  it("対応どおりに値が入る", () => {
    const src = ["摘要", "金額"];
    const m = matchColumns(["金額", "摘要"], src);
    const out = applyMapping([{ 摘要: "打合せ", 金額: "720" }], m.pairs);
    expect(out).toEqual([{ 金額: "720", 摘要: "打合せ" }]);
  });

  it("対応が無い列は空文字で埋める（値を捏造しない）", () => {
    const m = matchColumns(["金額", "摘要"], ["金額"]);
    expect(applyMapping([{ 金額: "720" }], m.pairs)).toEqual([{ 金額: "720", 摘要: "" }]);
  });
});

describe("normalizeName", () => {
  it("NFKC・空白除去・小文字化のみ（意味は推測しない）", () => {
    expect(normalizeName("　金 額　")).toBe("金額");
    expect(normalizeName("Ｎｏ．")).toBe("no.");
    expect(normalizeName("借方金額")).not.toBe(normalizeName("金額"));
  });
});

describe("unknownColumns", () => {
  it("定義どおりの列だけなら空", () => {
    expect(unknownColumns(["氏名", "住所"], [{ 氏名: "佐伯", 住所: "港町" }])).toEqual([]);
  });

  it("綴り違いの列を見逃さない", () => {
    expect(unknownColumns(["氏名"], [{ 氏名: "佐伯", 氏名漢字: "佐伯" }])).toEqual(["氏名漢字"]);
  });

  it("複数行にまたがっても重複なく挙げる", () => {
    expect(
      unknownColumns(["a"], [{ a: 1, x: 2 }, { a: 3, x: 4, y: 5 }]),
    ).toEqual(["x", "y"]);
  });

  it("内部の列（__rowid）は数えない", () => {
    expect(unknownColumns(["a"], [{ __rowid: 7, a: 1 }])).toEqual([]);
  });

  it("行が空でも落ちない", () => {
    expect(unknownColumns(["a"], [])).toEqual([]);
  });
});

/**
 * 2 回目以降の取り込みのスキーマチェック。
 *
 * 物理は VARCHAR なので、型に収まらない値でも **エラーを出さずに入る**。
 * 型だけが「数値」と言い続けて中身が文字列になる、が放っておくと起きる。
 */
describe("typeViolations", () => {
  const columns = [
    { name: "金額", type: "number" },
    { name: "申請日", type: "date" },
    { name: "氏名", type: "string" },
    { name: "区分", type: "enum" },
  ];

  it("型に収まる行は何も挙げない", () => {
    expect(
      typeViolations(columns, [
        { 金額: "1000", 申請日: "2026-12-11", 氏名: "佐伯 久", 区分: "全壊" },
      ]),
    ).toEqual([]);
  });

  it("数値の列に数でない値が来たら挙げる（件数と実際の値）", () => {
    const v = typeViolations(columns, [
      { 金額: "1000" },
      { 金額: "不明" },
      { 金額: "調査中" },
      { 金額: "―" },
      { 金額: "未定" },
    ]);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ column: "金額", expected: "number", count: 4 });
    expect(v[0].examples).toEqual(["不明", "調査中", "―"]); // 例は 3 件まで
  });

  it("日付は DuckDB が読める形だけを通す（YYYYMMDD は読めない）", () => {
    const v = typeViolations(columns, [{ 申請日: "20261211" }, { 申請日: "2026/12/11" }]);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ column: "申請日", count: 1, examples: ["20261211"] });
  });

  it("空は数えない（未入力はどの型でも起こる）", () => {
    expect(typeViolations(columns, [{ 金額: "" }, { 金額: "  " }, { 金額: null }])).toEqual([]);
  });

  it("文字列・選択肢の列は見ない（何でも入る）", () => {
    expect(typeViolations(columns, [{ 氏名: "1000", 区分: "2026-99-99" }])).toEqual([]);
  });

  it("人が読める一文にする", () => {
    const v = typeViolations(columns, [{ 金額: "不明" }]);
    const s = describeViolations(v);
    expect(s).toContain("「金額」は数値の列ですが");
    expect(s).toContain("1件");
    expect(s).toContain("不明");
  });
});
