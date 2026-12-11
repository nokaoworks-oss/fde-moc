import { describe, it, expect } from "vitest";
import { WRITE_MODES, WRITE_MODE_ORDER, writeModeLabel } from "./write-modes";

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
