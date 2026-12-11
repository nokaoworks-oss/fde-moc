import { describe, it, expect } from "vitest";
import { outOfDate } from "./freshness";

const T = (n: number) => `2026-01-0${n}T00:00:00.000Z`;

describe("outOfDate", () => {
  it("入力を持たないもの（取込元）は判定しない", () => {
    expect(outOfDate("a", new Map([["a", T(1)]]), new Map())).toBeNull();
  });

  it("直接の入力が新しければ「親に対して古い」", () => {
    const at = new Map([["src", T(5)], ["out", T(2)]]);
    const deps = new Map([["out", ["src"]]]);
    expect(outOfDate("out", at, deps)).toBe("parent");
  });

  it("直接の入力は追いついていて、もっと上流だけが新しければ「先祖に対して古い」", () => {
    // raw(5) → mid(2) → leaf(3): leaf は mid より新しいが、raw が一番新しい
    const at = new Map([["raw", T(5)], ["mid", T(2)], ["leaf", T(3)]]);
    const deps = new Map([["mid", ["raw"]], ["leaf", ["mid"]]]);
    expect(outOfDate("leaf", at, deps)).toBe("ancestor");
    expect(outOfDate("mid", at, deps)).toBe("parent");
  });

  it("全部追いついていれば古くない", () => {
    const at = new Map([["raw", T(1)], ["mid", T(2)], ["leaf", T(3)]]);
    const deps = new Map([["mid", ["raw"]], ["leaf", ["mid"]]]);
    expect(outOfDate("leaf", at, deps)).toBeNull();
  });

  it("入力が複数あるとき、1 つでも新しければ「親に対して古い」", () => {
    const at = new Map([["a", T(1)], ["b", T(9)], ["out", T(5)]]);
    const deps = new Map([["out", ["a", "b"]]]);
    expect(outOfDate("out", at, deps)).toBe("parent");
  });

  it("定義が循環していても止まる", () => {
    const at = new Map([["a", T(1)], ["b", T(1)]]);
    const deps = new Map([["a", ["b"]], ["b", ["a"]]]);
    expect(outOfDate("a", at, deps)).toBeNull();
  });

  it("時刻が分からない上流は、新しいとみなさない", () => {
    const at = new Map([["out", T(2)]]);
    const deps = new Map([["out", ["unknown"]]]);
    expect(outOfDate("out", at, deps)).toBeNull();
  });
});
