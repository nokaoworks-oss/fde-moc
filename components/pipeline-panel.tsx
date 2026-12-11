"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  DeferredGraph,
  GraphCanvas,
  GraphCanvasMessage,
  GraphCanvasLoading,
} from "@/components/deferred-graph";

/**
 * パイプラインの包み。**選ばれてから編集画面（＝図のライブラリを含む）を読み込む。**
 * 選択肢（保存済みのパイプライン）は定義の一覧から取る ―― 軽い口なので
 * 図のライブラリは要らない。
 */
const PipelineEditor = dynamic(
  () => import("@/components/pipeline-editor").then((m) => m.PipelineEditor),
  { ssr: false, loading: () => <GraphCanvasLoading /> },
);

const NEW = "__new__";

export function PipelinePanel() {
  const [value, setValue] = useState("");
  const [pipes, setPipes] = useState<{ id: string; label: string }[] | null>(null);

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => (r.ok ? r.json() : { pipelines: [] }))
      .then((d) =>
        setPipes(
          (d.pipelines ?? [])
            .filter((p: { kind: string }) => p.kind === "graph")
            .map((p: { id: string; label: string }) => ({ id: p.id, label: p.label })),
        ),
      )
      .catch(() => setPipes([]));
  }, []);

  if (pipes === null) {
    return (
      <GraphCanvas>
        <GraphCanvasMessage title="保存済みのパイプラインを調べています…" />
      </GraphCanvas>
    );
  }

  return (
    <DeferredGraph
      label="開くパイプライン"
      placeholder="選んでください"
      options={[
        [NEW, "新しく作る"],
        ...pipes.map((p): [string, string] => [p.id, p.label]),
      ]}
      value={value}
      onChange={setValue}
      prompt="開くパイプラインを選んでください"
      promptHint="新しく作るか、保存済みのものを選びます。"
    >
      <PipelineEditor openId={value === NEW ? undefined : value} />
    </DeferredGraph>
  );
}
