import { createHash } from "node:crypto";
import type { PipelineDef } from "@/lib/ontology/schema";

function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonical).sort().join(",")}]`;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}

function digest(v: unknown): string {
  return createHash("sha256").update(canonical(v)).digest("hex").slice(0, 16);
}

export function pipelineLogicHash(p: PipelineDef): string {
  if (p.kind === "transform") return digest({ kind: p.kind, spec: p.spec });
  if (p.kind === "graph")
    return digest({
      kind: p.kind,
      nodes: p.graph.nodes.map((n) => ({ id: n.id, op: n.op })),
      edges: p.graph.edges,
      outputNode: p.graph.outputNode,
    });
  return digest({
    kind: p.kind,
    source: p.source,
    target: p.target,
    idColumn: p.idColumn,
    map: p.map,
    linkMap: p.linkMap,
    replace: p.replace,
  });
}
