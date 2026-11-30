import { describe, it, expect } from "vitest";
import { selectFields } from "./select";

/**
 * 受信データから列を決める。
 *
 * ここが緩むと、API の応答の形がそのまま台帳の形になる。
 * 入れ子が JSON 文字列のまま列になっても、行数と列名は揃っているので気づけない
 * ―― ファイルの取込で JSON を受け取らないことにしたのと同じ理由で、ここも宣言で決める。
 */

const rows = [
  { id: "1", name: "福島県沖", mag: "4.0", detail: [{ code: "07" }] },
  { id: "2", name: "徳島県北部", mag: "3.1", detail: [{ code: "36" }] },
];

describe("selectFields", () => {
  it("宣言した項目だけを、宣言した順に取る", () => {
    expect(selectFields(rows, ["name", "id"])).toEqual([
      { name: "福島県沖", id: "1" },
      { name: "徳島県北部", id: "2" },
    ]);
  });

  it("宣言しなかった入れ子は列にならない", () => {
    const out = selectFields(rows, ["id", "mag"]);
    expect(Object.keys(out[0])).toEqual(["id", "mag"]);
  });

  it("宣言が空なら受信したままにする（これまでの振る舞い）", () => {
    expect(selectFields(rows, [])).toBe(rows);
  });

  it("宣言した項目が受信データに無ければ止める（空欄で埋めない）", () => {
    expect(() => selectFields(rows, ["id", "magnitude", "place"])).toThrow(
      "受信データに、定義で指定した項目がありません: magnitude、place",
    );
  });

  it("一部の行にしか無い項目は通す（空欄で埋める）", () => {
    // 受信側が省略しただけで、項目そのものは存在する。
    // ここで止めると、たまたま欠けた 1 行のために同期全体が落ちる
    const mixed = [{ id: "1", note: "あり" }, { id: "2" }];
    expect(selectFields(mixed, ["id", "note"])).toEqual([
      { id: "1", note: "あり" },
      { id: "2", note: "" },
    ]);
  });

  it("行が無ければ、宣言があっても止める（取れたことにしない）", () => {
    expect(() => selectFields([], ["id"])).toThrow("id");
  });
});
