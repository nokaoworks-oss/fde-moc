import { describe, it, expect } from "vitest";
import { compareRows, same } from "./materialize";

/**
 * 確定（書き戻し）の突き合わせ。
 * ここが壊れると「繰越したあとに前期を直しても誰も気づかない」状態に戻るので、
 * 実際に踏んだ不具合をそのままテストにしてある。
 */

const KEY = "line_id";
const COLS = ["account_code", "debit", "credit"];

describe("same", () => {
  it("DuckDB は全て VARCHAR なので、数値として読める値は数値で比べる", () => {
    expect(same("1443500", 1443500)).toBe(true);
    expect(same(" 100 ", "100")).toBe(true);
    expect(same("100.0", "100")).toBe(true);
    expect(same("1443500", "1493500")).toBe(false);
  });

  it("空文字と 0 は別物として扱う（未入力と金額ゼロを混同しない）", () => {
    expect(same("", "0")).toBe(false);
    expect(same(null, "")).toBe(true);
  });
});

describe("compareRows", () => {
  const computed = [
    { line_id: "N001-110", account_code: "110", debit: 1443500, credit: 0 },
    { line_id: "N001-120", account_code: "120", debit: 3700000, credit: 0 },
  ];

  it("確定済みと一致していれば confirmed", () => {
    const r = compareRows(computed, computed, KEY, COLS);
    expect(r).toMatchObject({ confirmed: 2, pending: 0, stale: 0 });
    expect(r.issues).toEqual([]);
  });

  it("まだ書き戻していない行は pending", () => {
    const r = compareRows(computed, [], KEY, COLS);
    expect(r).toMatchObject({ confirmed: 0, pending: 2, stale: 0 });
  });

  it("確定後に上流が変わった行は stale として、期待値と実データを両方返す", () => {
    // 実際に踏んだ不具合: 繰越後に前期へ 50,000 円足すと普通預金だけがズレる
    const actual = [
      { line_id: "N001-110", account_code: "110", debit: "1443500", credit: "0" },
      { line_id: "N001-120", account_code: "120", debit: "3700000", credit: "0" },
    ];
    const changed = [{ ...computed[0], debit: 1493500 }, computed[1]];
    const r = compareRows(changed, actual, KEY, COLS);
    expect(r).toMatchObject({ confirmed: 1, pending: 0, stale: 1 });
    expect(r.issues).toEqual([
      { key: "N001-110", column: "debit", expected: "1493500", actual: "1443500" },
    ]);
  });

  it("主キーが空の行は確定の対象にしない", () => {
    const r = compareRows([{ line_id: "  ", debit: 1 }], [], KEY, COLS);
    expect(r).toMatchObject({ confirmed: 0, pending: 0, stale: 0 });
  });

  it("突き合わせる列を限定できる（確定先にしか無い列は触らない）", () => {
    const actual = [{ line_id: "N001-110", account_code: "110", debit: 1443500, credit: 0, memo: "後から書いた" }];
    const r = compareRows([computed[0]], actual, KEY, COLS);
    expect(r.stale).toBe(0);
  });

  it("食い違いの列挙には上限がある（全部出しても読めない）", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ line_id: `k${i}`, debit: 1 }));
    const shifted = many.map((r) => ({ ...r, debit: 2 }));
    const r = compareRows(shifted, many, KEY, ["debit"], 5);
    expect(r.stale).toBe(30);
    expect(r.issues).toHaveLength(5);
  });
});
