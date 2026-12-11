import { describe, it, expect } from "vitest";
import { WRITE_MODES, WRITE_MODE_ORDER, writeModeLabel, isWriteMode } from "./write-modes";

describe("書き込み方の呼び名", () => {
  it("並びと定義が揃っている", () => {
    expect(WRITE_MODE_ORDER).toEqual(Object.keys(WRITE_MODES));
  });

  it("定義の呼び名をそのまま返す（画面ごとに言い換えない）", () => {
    expect(writeModeLabel("replace")).toBe("全置換");
    expect(writeModeLabel("append")).toBe("追記");
    expect(writeModeLabel("merge")).toBe("差分マージ");
  });

  it("知らない値は加工せず返す（勝手に別の名前にしない）", () => {
    expect(writeModeLabel("snapshot")).toBe("snapshot");
  });
});

describe("外から来た値の判定", () => {
  it("3 つの書き込み方だけ通す", () => {
    expect(["replace", "append", "merge"].every(isWriteMode)).toBe(true);
  });

  it("知らない値は通さない（既定に落とすと黙って全置換になる）", () => {
    expect(isWriteMode("snapshot")).toBe(false);
    expect(isWriteMode("REPLACE")).toBe(false);
    expect(isWriteMode("")).toBe(false);
  });
});
