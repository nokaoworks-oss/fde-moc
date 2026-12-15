import { describe, it, expect } from "vitest";
import { stripRawDetail } from "./share";
import type { LineageNode } from "./types";

const node: LineageNode = {
  id: "ds:x",
  label: "被災者名簿",
  kind: "dataset",
  depth: 0,
  state: {
    build: "succeeded",
    lastBuiltAt: "2026-12-11T00:00:00Z",
    outOfDate: { data: "parent", logic: false },
    openIssues: 2,
    rowCount: 43,
    columns: ["氏名", "生年月日", "口座番号"],
    size: { rows: 43, columns: 3 },
  },
};

describe("stripRawDetail", () => {
  it("列名と行数を落とす（何を持っている表かが分かってしまう）", () => {
    const s = stripRawDetail(node).state;
    expect(s).not.toHaveProperty("columns");
    expect(s).not.toHaveProperty("rowCount");
    expect(s).not.toHaveProperty("size");
  });

  it("来歴として要るものは残す（これが無いと問いに答えられない）", () => {
    const s = stripRawDetail(node).state;
    expect(s.build).toBe("succeeded");
    expect(s.lastBuiltAt).toBe("2026-12-11T00:00:00Z");
    expect(s.outOfDate).toEqual({ data: "parent", logic: false });
    expect(s.openIssues).toBe(2);
  });

  it("元のノードを書き換えない", () => {
    stripRawDetail(node);
    expect(node.state.columns).toHaveLength(3);
  });
});
