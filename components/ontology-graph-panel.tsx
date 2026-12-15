"use client";

import dynamic from "next/dynamic";
import {
  COMPACT_GRAPH_HEIGHT,
  GraphCanvas,
  GraphCanvasLoading,
  GraphCanvasMessage,
} from "@/components/deferred-graph";
import type { RelObject } from "@/lib/ontology/relations";

const OntologyGraph = dynamic(
  () => import("@/components/ontology-graph").then((m) => m.OntologyGraph),
  { ssr: false, loading: () => <GraphCanvasLoading className={COMPACT_GRAPH_HEIGHT} /> },
);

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
