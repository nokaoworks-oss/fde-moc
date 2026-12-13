"use client";

import dynamic from "next/dynamic";
import {
  COMPACT_GRAPH_HEIGHT,
  GraphCanvas,
  GraphCanvasLoading,
  GraphCanvasMessage,
} from "@/components/deferred-graph";
import type { RelObject } from "@/lib/ontology/relations";

/**
 * 関係図の包み。**図の本体（＝`@xyflow/react` を含む）は選ばれてから読み込む。**
 * `next/dynamic` はクライアント側でしかコード分割されない（Next の lazy-loading
 * ガイド: Server Component から動的 import するとコード分割されない）ので、
 * ここを `"use client"` にして包んでいる。
 */
const OntologyGraph = dynamic(
  () => import("@/components/ontology-graph").then((m) => m.OntologyGraph),
  { ssr: false, loading: () => <GraphCanvasLoading className={COMPACT_GRAPH_HEIGHT} /> },
);

/**
 * 選ぶのは画面の上の「開くテーブル」1 か所だけ。ここで別に選ばせると、
 * 同じものを 2 回選ぶことになる。選ばれるまでは枠だけ出す（高さを変えない）。
 */
export function OntologyGraphPanel({
  objects,
  selectedType,
}: {
  objects: RelObject[];
  selectedType: string;
}) {
  if (!selectedType)
    return (
      <GraphCanvas className={COMPACT_GRAPH_HEIGHT}>
        <GraphCanvasMessage
          title="開くテーブルを選んでください"
          hint="選んだテーブルと、その隣にあるテーブルのつながりを描きます。"
        />
      </GraphCanvas>
    );
  return <OntologyGraph objects={objects} selectedType={selectedType} />;
}
