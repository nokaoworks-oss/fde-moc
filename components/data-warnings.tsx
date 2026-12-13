"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/**
 * 「この画面の数字は疑わしいかもしれない」を、作業する場所に出す。
 *
 * 出すのは **確定（書き戻し）済みの内容が、計算結果と食い違っているとき** だけ。
 * 古い数字のまま集計・帳票を出すと、確定済みの部分だけ食い違うため。
 * 帳票にも出す（print:hidden にしない）―― 疑わしい数字のまま配るのが一番まずい。
 *
 * **データの妥当性検証（defs/checks）の結果は、ここには出さない。**
 * 課題の置き場は issue 管理に 1 つ（`check-hits.tsx`）。
 *
 * 自動では直さない。何が疑わしいかを示すだけで、判断は人がする。
 */

type Stale = { pipelineId: string; sourceId: string; sourceName: string; stale: number };

export function DataWarnings() {
  const [stale, setStale] = useState<Stale[]>([]);

  useEffect(() => {
    fetch("/api/materializations")
      .then((r) => r.json())
      .then((d: { materializations?: Stale[] }) =>
        setStale((d.materializations ?? []).filter((m) => m.stale > 0)),
      )
      .catch(() => setStale([]));
  }, []);

  if (stale.length === 0) return null;

  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm space-y-2.5">
      {stale.map((m) => (
        <div key={m.pipelineId} className="flex items-start gap-2.5">
          <AlertTriangle className="size-4 mt-0.5 shrink-0 text-destructive" />
          <div>
            <div className="font-medium">確定済みの数字が古くなっています（{m.stale}件）</div>
            <div className="text-muted-foreground mt-0.5">
              「{m.sourceName}」を確定したあとに元データが変わりました。
              このまま集計・帳票を出すと、確定済みの部分だけ古い数字のままになります。
              <Link
                href={`/datasets?id=${encodeURIComponent(m.sourceId)}`}
                className="ml-1 underline underline-offset-2 hover:text-foreground print:hidden"
              >
                確定し直す
              </Link>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
