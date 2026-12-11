import { createHash } from "node:crypto";
import type { PipelineDef } from "@/lib/ontology/schema";

/** キー順・配列順に依存しない正規形（中身が同じなら必ず同じ文字列）。 */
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

/**
 * パイプライン定義の「計算の中身」の指紋。
 *
 * 派生データセットを作り直したときに控えておき、いまの定義と食い違えば
 * 「ロジックが古い（定義を直したのに作り直していない）」と分かる。
 *
 * ファイルの更新時刻を使わないのは、ブランチを切り替えるだけで時刻が動くから。
 * 切り替えただけで全部が古く見えると、誰も色を信用しなくなる。
 *
 * **表示だけの値は指紋に入れない。** ノードの位置やラベルを入れると、
 * 図を見やすく並べ替えただけで「ロジックが古い」になる。
 */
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
