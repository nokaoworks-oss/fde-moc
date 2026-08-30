import { describe, it, expect } from "vitest";
import { cmp, compare, matchesAll } from "./filter";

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
