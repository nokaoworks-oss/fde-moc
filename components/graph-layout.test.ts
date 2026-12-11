import { describe, it, expect } from "vitest";
import { depthsOf, layoutNodes } from "./graph-parts";

describe("グラフの深さ", () => {
  it("入ってくる辺が無いノードが 0 列目、あとは親の最大 + 1", () => {
    const d = depthsOf(["a", "b", "j", "s"], [
      { from: "a", to: "j" },
      { from: "b", to: "j" },
      { from: "j", to: "s" },
    ]);
    expect(d).toEqual({ a: 0, b: 0, j: 1, s: 2 });
  });

  it("合流は深いほうに合わせる（浅い枝に引きずられない）", () => {
    const d = depthsOf(["a", "x", "y", "z"], [
      { from: "a", to: "x" },
      { from: "x", to: "y" },
      { from: "a", to: "z" },
      { from: "y", to: "z" },
    ]);
    expect(d.z).toBe(3);
  });

  it("循環があっても止まらない（壊れた定義でも描けるほうが直せる）", () => {
    const d = depthsOf(["a", "b"], [{ from: "a", to: "b" }, { from: "b", to: "a" }]);
    expect(Object.keys(d).sort()).toEqual(["a", "b"]);
  });

  it("並べ直すと、重ならず左から右へ並ぶ", () => {
    const edges = [{ from: "a", to: "j" }, { from: "b", to: "j" }];
    const depth = depthsOf(["a", "b", "j"], edges);
    const pos = layoutNodes(
      ["a", "b", "j"].map((id) => ({ id, depth: depth[id] })),
      edges,
    );
    expect(pos.a.x).toBe(pos.b.x);          // 起点は同じ列
    expect(pos.a.y).not.toBe(pos.b.y);      // 同じ場所に重ならない
    expect(pos.j.x).toBeGreaterThan(pos.a.x); // 合流は右側
  });
});
