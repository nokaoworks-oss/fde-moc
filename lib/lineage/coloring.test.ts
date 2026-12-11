import { describe, it, expect } from "vitest";
import { swatchOf, LEGENDS } from "./coloring";
import type { LineageState } from "./types";

const base: LineageState = {
  build: "never",
  outOfDate: { data: null, logic: false },
  openIssues: 0,
  columns: ["a"],
};
const NOW = Date.parse("2026-01-10T12:00:00.000Z");

describe("swatchOf", () => {
  it("返す key は必ず凡例にある（色と説明がずれない）", () => {
    const cases: LineageState[] = [
      base,
      { ...base, build: "failed" },
      { ...base, outOfDate: { data: "parent", logic: false } },
      { ...base, outOfDate: { data: "ancestor", logic: true } },
      { ...base, outOfDate: { data: null, logic: true } },
      { ...base, openIssues: 5 },
      { ...base, lastBuiltAt: "2026-01-10T11:30:00.000Z" },
      { ...base, columns: undefined },
    ];
    for (const by of ["build", "outOfDate", "issues", "lastBuilt"] as const)
      for (const s of cases)
        expect(LEGENDS[by].map((x) => x.key)).toContain(swatchOf(by, s, NOW).key);
  });

  it("最新性は 親 > 先祖 > ロジック の順に重い方を出す", () => {
    expect(swatchOf("outOfDate", { ...base, outOfDate: { data: "parent", logic: true } }, NOW).key).toBe("parent");
    expect(swatchOf("outOfDate", { ...base, outOfDate: { data: "ancestor", logic: true } }, NOW).key).toBe("ancestor");
    expect(swatchOf("outOfDate", { ...base, outOfDate: { data: null, logic: true } }, NOW).key).toBe("logic");
    expect(swatchOf("outOfDate", base, NOW).key).toBe("fresh");
  });

  it("データセット以外は最新性の対象外", () => {
    expect(swatchOf("outOfDate", { ...base, columns: undefined }, NOW).key).toBe("unknown");
  });

  it("経過時間は境界で切り替わる", () => {
    const at = (iso: string) => swatchOf("lastBuilt", { ...base, lastBuiltAt: iso }, NOW).key;
    expect(at("2026-01-10T11:30:00.000Z")).toBe("hour");
    expect(at("2026-01-10T06:00:00.000Z")).toBe("day");
    expect(at("2026-01-06T12:00:00.000Z")).toBe("week");
    expect(at("2025-12-01T12:00:00.000Z")).toBe("old");
    expect(swatchOf("lastBuilt", base, NOW).key).toBe("never");
  });

  it("Issue は件数で 3 段階", () => {
    expect(swatchOf("issues", base, NOW).key).toBe("none");
    expect(swatchOf("issues", { ...base, openIssues: 2 }, NOW).key).toBe("some");
    expect(swatchOf("issues", { ...base, openIssues: 3 }, NOW).key).toBe("many");
  });
});
