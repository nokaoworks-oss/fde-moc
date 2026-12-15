"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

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
