import { describe, it, expect } from "vitest";
import { flattenContourPath, graphFromContourPath } from "./to-pipeline";
import type { ContourPathDef } from "@/lib/ontology/schema";

const limit = (n: number) => ({ op: "limit" as const, count: n });
const chart = { board: "chart" as const, viz: "bar" as const, fn: "count" as const };

function path(id: string, from: ContourPathDef["from"], steps: ContourPathDef["steps"]): ContourPathDef {
  return { id, label: id, from, steps };
}

describe("flattenContourPath", () => {
  it("起点がデータセットのパスは、そのまま手順になる", () => {
    const ps = [path("a", { kind: "dataset", dataset: "ds1" }, [limit(10), limit(5)])];
    expect(flattenContourPath(ps, "a")).toEqual({ source: "ds1", steps: [limit(10), limit(5)], charts: 0 });
  });

  it("起点が別のパスなら、上流の手順を前につなげる", () => {
    const ps = [
      path("a", { kind: "dataset", dataset: "ds1" }, [limit(10)]),
      path("b", { kind: "path", path: "a" }, [limit(5)]),
    ];
    expect(flattenContourPath(ps, "b")).toEqual({ source: "ds1", steps: [limit(10), limit(5)], charts: 0 });
  });

  it("図のボードは落とし、落とした枚数を返す（黙って消さない）", () => {
    const ps = [path("a", { kind: "dataset", dataset: "ds1" }, [chart, limit(3), chart])];
    const r = flattenContourPath(ps, "a");
    expect(r.steps).toEqual([limit(3)]);
    expect(r.charts).toBe(2);
  });

  it("起点が循環していたら止まらずに断る", () => {
    const ps = [
      path("a", { kind: "path", path: "b" }, []),
      path("b", { kind: "path", path: "a" }, []),
    ];
    expect(() => flattenContourPath(ps, "a")).toThrow(/循環/);
  });

  it("起点にしたパスが無ければ断る", () => {
    const ps = [path("a", { kind: "path", path: "nope" }, [])];
    expect(() => flattenContourPath(ps, "a")).toThrow(/見つかりません/);
  });
});

describe("graphFromContourPath", () => {
  it("1 入力のステップは 1 本道のグラフになる", () => {
    const ps = [path("a", { kind: "dataset", dataset: "ds1" }, [limit(10), limit(5)])];
    const { graph } = graphFromContourPath(ps, "a");
    expect(graph.nodes.map((n) => n.op.op)).toEqual(["source", "step", "step"]);
    expect(graph.edges).toEqual([
      { from: "n1", to: "n2" },
      { from: "n2", to: "n3" },
    ]);
    expect(graph.outputNode).toBe("n3");
  });

  it("結合は相手の起点ノードを脇に生やして左右につなぐ", () => {
    const join = {
      op: "join" as const,
      dataset: "ds2",
      kind: "left" as const,
      on: [{ left: "k", right: "k" }],
    };
    const ps = [path("a", { kind: "dataset", dataset: "ds1" }, [join])];
    const { graph } = graphFromContourPath(ps, "a");
    expect(graph.nodes.map((n) => n.op.op)).toEqual(["source", "source", "join"]);
    expect(graph.edges).toEqual([
      { from: "n1", to: "n3", handle: "left" },
      { from: "n2", to: "n3", handle: "right" },
    ]);
    expect(graph.outputNode).toBe("n3");
  });

  it("ユニオンも相手を脇に生やす", () => {
    const ps = [path("a", { kind: "dataset", dataset: "ds1" }, [{ op: "union" as const, dataset: "ds2" }])];
    const { graph } = graphFromContourPath(ps, "a");
    expect(graph.nodes.map((n) => n.op.op)).toEqual(["source", "source", "union"]);
    expect(graph.edges).toEqual([
      { from: "n1", to: "n3" },
      { from: "n2", to: "n3" },
    ]);
  });
});
