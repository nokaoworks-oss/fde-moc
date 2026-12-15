import { describe, expect, it } from "vitest";
import { buildAdjacency, computeHiddenNodes, reachable, toggled, upstreamGraph } from "./collapse";

const edges = [
  { from: "a", to: "b" },
  { from: "b", to: "c" },
  { from: "a", to: "d" },
];
const adj = buildAdjacency(edges);

describe("折りたたみ", () => {
  it("隣接を作る", () => {
    expect(adj.upSet).toEqual(new Set(["b", "c", "d"]));
    expect(adj.downSet).toEqual(new Set(["a", "b"]));
  });

  it("下流・上流を全部たどる", () => {
    expect(reachable(adj, "a", "right")).toEqual(new Set(["b", "c", "d"]));
    expect(reachable(adj, "c", "left")).toEqual(new Set(["b", "a"]));
  });

  it("押すと隠れ、もう一度押すと戻る", () => {
    const hidden = toggled(new Set(), adj, "a", "right");
    expect(hidden).toEqual(new Set(["b", "c", "d"]));
    expect(toggled(hidden, adj, "a", "right")).toEqual(new Set());
  });

  it("隣が無い向きは何も変えない", () => {
    expect(toggled(new Set(), adj, "a", "left")).toEqual(new Set());
  });

  it("隠すと決めたノードの隣は残す。隣でないノードは、上流がすべて隠れたら隠す", () => {
    const ids = new Set(["a", "b", "c", "d", "e"]);
    const chain = [...edges, { from: "c", to: "e" }];
    expect(computeHiddenNodes(ids, chain, new Set(["b"]))).toEqual(new Set(["b"]));
    expect(computeHiddenNodes(ids, chain, new Set(["b", "c"]))).toEqual(new Set(["b", "c"]));
  });
});

describe("プレビュー用の上流だけのグラフ", () => {
  it("自分と上流だけを残し、下流・並びの枝は含めない", () => {
    const nodes = ["a", "b", "c", "d"].map((id) => ({ id }));
    const g = upstreamGraph(nodes, edges, "b");
    expect(g.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(g.edges).toEqual([{ from: "a", to: "b" }]);
  });

  it("起点だけなら、そのノード 1 つ", () => {
    const g = upstreamGraph([{ id: "a" }, { id: "b" }], [{ from: "a", to: "b" }], "a");
    expect(g.nodes).toEqual([{ id: "a" }]);
    expect(g.edges).toEqual([]);
  });
});
