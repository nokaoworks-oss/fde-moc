"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/**
 * 「確定済みの数字が古くなっている」警告。
 *
 * 確定（書き戻し）したあとに元データが変わると、書き戻した行だけが取り残される。
 * 会計の年次繰越が典型で、放置すると翌期の数字が黙って食い違う。検証(/ci)にも
 * 出しているが、記帳する人はそこを見ないので、作業する画面と帳票の両方に出す。
 *
 * 業務非依存: 確定の宣言（defs の output.materializeInto）があるものを一律に扱う。
 */

type Status = {
  pipelineId: string;
  sourceId: string;
  sourceName: string;
  targetName: string;
  stale: number;
  pending: number;
};

export function StaleBanner() {
  const [stale, setStale] = useState<Status[]>([]);

  useEffect(() => {
    fetch("/api/materializations")
      .then((r) => r.json())
      .then((d: { materializations?: Status[] }) =>
        setStale((d.materializations ?? []).filter((m) => m.stale > 0)),
      )
      .catch(() => setStale([]));
  }, []);

  if (stale.length === 0) return null;

  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
      {stale.map((m) => (
        <div key={m.pipelineId} className="flex items-start gap-2.5">
          <AlertTriangle className="size-4 mt-0.5 shrink-0 text-destructive" />
          <div>
            <div className="font-medium">
              確定済みの数字が古くなっています（{m.stale}件）
            </div>
            <div className="text-muted-foreground mt-0.5">
              「{m.sourceName}」を確定したあとに元データが変わりました。
              このまま集計・帳票を出すと、確定済みの部分だけ古い数字のままになります。
              <Link
                href={`/datasets?id=${encodeURIComponent(m.sourceId)}`}
                className="ml-1 underline underline-offset-2 hover:text-foreground print:hidden"
              >
                データセットで確定し直す
              </Link>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
