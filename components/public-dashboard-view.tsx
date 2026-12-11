"use client";

import { useEffect, useState } from "react";
import { KvChartView, type KvData } from "@/components/chart-parts";
import { StyledSelect } from "@/components/ui/styled-select";
import type { ChartViz } from "@/lib/ontology/schema";

/**
 * 公開ダッシュボードの画面。
 *
 * 出るのは **集計だけ**。行をそのまま出すウィジェットは口の側（`/api/public/dashboard`）で
 * 落としてある。落とした数だけは出す ―― 黙って減らすと、見ている人は
 * 「これで全部だ」と受け取る。
 */

type Tile = {
  id?: string;
  title?: string;
  viz: string;
  objectLabel?: string;
  measureLabel?: string;
  value?: number;
  attrLabel?: string;
  data?: { key: string; count: number }[];
};

type Doc = {
  title: string;
  note: string;
  params: { name: string; label: string; value: string; options: string[] }[];
  tiles: Tile[];
  hidden: number;
};

export function PublicDashboardView({ publishKey }: { publishKey: string }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [missing, setMissing] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});

  useEffect(() => {
    void (async () => {
      const q = new URLSearchParams({ key: publishKey });
      for (const [k, v] of Object.entries(chosen)) q.set(`p_${k}`, v);
      const res = await fetch(`/api/public/dashboard?${q}`);
      if (!res.ok) {
        setMissing(true);
        return;
      }
      setDoc(await res.json());
    })();
  }, [publishKey, chosen]);

  if (missing)
    return (
      <div className="space-y-2">
        <h1 className="text-lg font-semibold">このページは公開されていません</h1>
        <p className="text-sm text-muted-foreground">
          リンクが間違っているか、公開が終了しています。リンクを配った担当にご確認ください。
        </p>
      </div>
    );
  if (!doc) return <p className="text-sm text-muted-foreground">読み込んでいます…</p>;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{doc.title}</h1>
        {doc.note && <p className="text-sm text-muted-foreground">{doc.note}</p>}
      </div>

      {doc.params.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {doc.params.map((p) => (
            <label key={p.name} className="flex items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">{p.label}</span>
              <StyledSelect
                value={chosen[p.name] ?? p.value}
                onChange={(v) => setChosen((c) => ({ ...c, [p.name]: v }))}
                options={p.options.map((o) => [o, o] as [string, string])}
              />
            </label>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {doc.tiles.map((t, i) => (
          <div key={t.id ?? i} className="space-y-2 rounded-lg border bg-card p-4">
            <p className="text-sm font-medium">{t.title || t.objectLabel}</p>
            {t.viz === "stat" ? (
              <p className="text-3xl font-semibold tabular-nums">
                {(t.value ?? 0).toLocaleString("ja-JP")}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {t.measureLabel}
                </span>
              </p>
            ) : (t.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">集計結果がありません。</p>
            ) : (
              <KvChartView
                data={(t.data ?? []).map((d) => ({ key: d.key, value: d.count })) as KvData}
                viz={t.viz as ChartViz}
              />
            )}
          </div>
        ))}
      </div>

      {doc.tiles.length === 0 && (
        <p className="text-sm text-muted-foreground">公開できるウィジェットがありません。</p>
      )}
      {doc.hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          このページには集計だけを載せています。個人が特定されうる一覧（{doc.hidden} 件）は公開していません。
        </p>
      )}
    </div>
  );
}
