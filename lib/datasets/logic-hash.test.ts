import { describe, it, expect } from "vitest";
import { pipelineLogicHash } from "./logic-hash";
import type { PipelineDef } from "@/lib/ontology/schema";

function graphPipe(over: Partial<Extract<PipelineDef, { kind: "graph" }>["graph"]> = {}): PipelineDef {
  return {
    kind: "graph",
    id: "p1",
    label: "ラベル",
    output: { dataset: "ds_out" },
    graph: {
      nodes: [
        { id: "n1", x: 0, y: 0, op: { op: "source", dataset: "ds1" } },
        { id: "n2", x: 240, y: 0, op: { op: "step", step: { op: "limit", count: 10 } } },
      ],
      edges: [{ from: "n1", to: "n2" }],
      outputNode: "n2",
      ...over,
    },
  } as PipelineDef;
}

describe("pipelineLogicHash", () => {
  it("同じ中身なら同じ指紋", () => {
    expect(pipelineLogicHash(graphPipe())).toBe(pipelineLogicHash(graphPipe()));
  });

  it("ノードを動かしても指紋は変わらない（位置は計算に関係ない）", () => {
    const moved = graphPipe({
      nodes: [
        { id: "n1", x: 999, y: -40, op: { op: "source", dataset: "ds1" } },
        { id: "n2", x: 12, y: 300, op: { op: "step", step: { op: "limit", count: 10 } } },
      ],
    });
    expect(pipelineLogicHash(moved)).toBe(pipelineLogicHash(graphPipe()));
  });

  it("ラベルを変えても指紋は変わらない", () => {
    const renamed = { ...graphPipe(), label: "別の名前" } as PipelineDef;
    expect(pipelineLogicHash(renamed)).toBe(pipelineLogicHash(graphPipe()));
  });

  it("加工の中身が変われば指紋も変わる", () => {
    const changed = graphPipe({
      nodes: [
        { id: "n1", x: 0, y: 0, op: { op: "source", dataset: "ds1" } },
        { id: "n2", x: 240, y: 0, op: { op: "step", step: { op: "limit", count: 99 } } },
      ],
    });
    expect(pipelineLogicHash(changed)).not.toBe(pipelineLogicHash(graphPipe()));
  });

  it("つなぎ方が変われば指紋も変わる", () => {
    const rewired = graphPipe({ edges: [], outputNode: "n1" });
    expect(pipelineLogicHash(rewired)).not.toBe(pipelineLogicHash(graphPipe()));
  });
});
