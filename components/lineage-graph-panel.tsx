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
 * 来歴図の包み。**選ばれてから図の本体を読み込む。**
 *
 * 選択肢（配られている来歴ファイル）の一覧は、図のライブラリを読まずに
 * ここで取る ―― 一覧だけなら軽い口（`/api/lineage/view` は id 無しで一覧のみ）。
 * 全体図は `data:raw` を持つ人だけ選べる。
 */
const LineageGraph = dynamic(
  () => import("@/components/lineage-graph").then((m) => m.LineageGraph),
  { ssr: false, loading: () => <GraphCanvasLoading /> },
);

const ALL = "__all__";

export function LineageGraphPanel({
  viewId,
  shared,
}: {
  viewId?: string;
  shared: boolean;
}) {
  // ?view= で名指しされていれば最初から描く（リンクで来た人を空の枠で迎えない）
  const [value, setValue] = useState(viewId ?? "");
  const [views, setViews] = useState<{ id: string; label: string }[] | null>(null);

  useEffect(() => {
    const url = shared ? "/api/lineage/view" : "/api/lineage/views";
    fetch(url)
      .then((r) => (r.ok ? r.json() : { views: [] }))
      .then((d) => setViews(d.views ?? []))
      .catch(() => setViews([]));
  }, [shared]);

  if (views === null) {
    return (
      <GraphCanvas>
        <GraphCanvasMessage title="来歴ファイルを調べています…" />
      </GraphCanvas>
    );
  }

  if (shared && views.length === 0) {
    return (
      <GraphCanvas>
        <GraphCanvasMessage
          title="この業務には来歴ファイルが配られていません"
          hint="必要であれば、システム管理者に業務単位での配布を依頼してください。"
        />
      </GraphCanvas>
    );
  }

  const options: [string, string][] = [
    ...(shared ? [] : ([[ALL, "全体図（取り込み元からすべて）"]] as [string, string][])),
    ...views.map((v): [string, string] => [v.id, v.label]),
  ];

  return (
    <DeferredGraph
      label="表示する来歴"
      placeholder="選んでください"
      options={options}
      value={value}
      onChange={setValue}
      prompt="表示する来歴を選んでください"
      promptHint={
        shared
          ? "あなたの業務に配られている来歴ファイルから選べます。"
          : "全体図は取り込み元からすべて辿るので、少し時間がかかります。"
      }
    >
      <LineageGraph viewId={value === ALL ? undefined : value} shared={shared} />
    </DeferredGraph>
  );
}
