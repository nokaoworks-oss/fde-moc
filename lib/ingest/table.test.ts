import { describe, it, expect } from "vitest";
import { decodeText, parseTable, inferColumnType, inferCompatibleTypes } from "./table";

/**
 * 取り込むファイルの文字コード。
 *
 * 日本語Windows の書き出し（会計ソフトを含む）は今も Shift_JIS が多い。
 * UTF-8 決め打ちで読むと、列名も値も文字化けしたまま、エラーも出さずに取り込まれる。
 * ここが緩むと「取り込めたのに全部読めない」に戻る。
 */

/** Shift_JIS(CP932) のバイト列を作る（Node に SJIS エンコーダは無いので既知の並びで書く）。 */
const sjis = (bytes: number[]) => Buffer.from(bytes);

// "旅費交通費" を CP932 で表したバイト列
const SJIS_RYOHI = sjis([0x97, 0xb7, 0x94, 0xef, 0x8c, 0xf0, 0x92, 0xca, 0x94, 0xef]);

describe("decodeText", () => {
  it("UTF-8 はそのまま読む", () => {
    const r = decodeText(Buffer.from("勘定科目", "utf8"));
    expect(r).toEqual({ text: "勘定科目", encoding: "utf-8" });
  });

  it("BOM 付き UTF-8 は BOM を捨てて読む", () => {
    const r = decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("摘要", "utf8")]));
    expect(r).toEqual({ text: "摘要", encoding: "utf-8" });
  });

  it("UTF-8 として成立しない並びは Shift_JIS として読む", () => {
    const r = decodeText(SJIS_RYOHI);
    expect(r).toEqual({ text: "旅費交通費", encoding: "shift_jis" });
  });

  it("ASCII だけなら UTF-8 とみなす（どちらで読んでも同じ）", () => {
    expect(decodeText(Buffer.from("V001,2026-04-01,23710")).encoding).toBe("utf-8");
  });

  it("空でも落ちない", () => {
    expect(decodeText(Buffer.alloc(0))).toEqual({ text: "", encoding: "utf-8" });
  });
});

describe("parseTable の文字コード", () => {
  it("Shift_JIS の CSV でも列名と値が読める", () => {
    // "科目,摘要\r\n旅費交通費,打合せ" を CP932 で
    const csv = Buffer.concat([
      sjis([0x89, 0xc8, 0x96, 0xda]), // 科目
      Buffer.from(","),
      sjis([0x93, 0x45, 0x97, 0x76]), // 摘要
      Buffer.from("\r\n"),
      SJIS_RYOHI,
      Buffer.from(","),
      sjis([0x91, 0xc5, 0x8d, 0x87, 0x82, 0xb9]), // 打合せ
    ]);
    const t = parseTable("shiwake.csv", csv);
    expect(t.encoding).toBe("shift_jis");
    expect(t.columns).toEqual(["科目", "摘要"]);
    expect(t.rows[0]).toEqual({ 科目: "旅費交通費", 摘要: "打合せ" });
  });

  it("UTF-8 の CSV はこれまでどおり読める", () => {
    const t = parseTable("x.csv", Buffer.from("科目,金額\n通信費,720\n", "utf8"));
    expect(t.encoding).toBe("utf-8");
    expect(t.rows[0]).toEqual({ 科目: "通信費", 金額: "720" });
  });
});

describe("日付の型推定が電話番号を誤判定しない", () => {
  it("固定電話の市外局番つき番号を日付にしない", () => {
    expect(inferColumnType(["0768-20-1000", "0768-20-1001"])).toBe("string");
    expect(inferCompatibleTypes(["0768-20-1000"])).not.toContain("date");
  });

  it("月が 13 以上・日が 32 以上のものは日付にしない", () => {
    expect(inferColumnType(["2024-13-01"])).toBe("string");
    expect(inferColumnType(["2024-01-32"])).toBe("string");
  });

  it("末尾に余りがあるものは日付にしない", () => {
    expect(inferColumnType(["2024-01-01-99"])).toBe("string");
  });

  it("ふつうの日付はこれまでどおり日付と判定する", () => {
    expect(inferColumnType(["2024-01-01", "2026-12-11"])).toBe("date");
    expect(inferColumnType(["2024/1/1", "2024/12/31"])).toBe("date");
    expect(inferColumnType(["2024-01-01 09:30"])).toBe("date");
    expect(inferCompatibleTypes(["2024-01-01"])).toContain("date");
  });
});
