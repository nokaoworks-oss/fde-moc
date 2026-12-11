"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { DeferredGraph, GraphCanvasLoading } from "@/components/deferred-graph";
import type { RelObject } from "@/lib/ontology/relations";

/**
 * 関係図の包み。**図の本体（＝`@xyflow/react` を含む）は選ばれてから読み込む。**
 * `next/dynamic` はクライアント側でしかコード分割されない（Next の lazy-loading
 * ガイド: Server Component から動的 import するとコード分割されない）ので、
 * ここを `"use client"` にして包んでいる。
 */
const OntologyGraph = dynamic(
  () => import("@/components/ontology-graph").then((m) => m.OntologyGraph),
  { ssr: false, loading: () => <GraphCanvasLoading /> },
);

export function OntologyGraphPanel({ objects }: { objects: RelObject[] }) {
  const [type, setType] = useState("");

  return (
    <DeferredGraph
      label="関係図に出す型"
      placeholder="選んでください"
      options={objects.map((o): [string, string] => [o.type, o.label])}
      value={type}
      onChange={setType}
      prompt="関係図に出す型を選んでください"
      promptHint="選んだ型と、その隣にある型のつながりを描きます。"
    >
      <OntologyGraph objects={objects} selectedType={type} />
    </DeferredGraph>
  );
}
