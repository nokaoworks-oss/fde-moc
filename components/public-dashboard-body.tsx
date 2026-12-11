import { KvChartView, type KvData } from "@/components/charts";
import type { PublicView } from "@/lib/publish/page";
import type { ChartViz } from "@/lib/ontology/schema";

/**
 * 公開ダッシュボードの中身。**Next のページと、静的 HTML の書き出しで同じものを使う。**
 *
 * 2 か所で別々に書くと、片方だけ直したときに「職員が確認した画面」と
 * 「住民が見るページ」が静かに食い違う。
 *
 * ここに `"use client"` の部品を足さないこと ―― 足した瞬間に公開ページが
 * React の土台（約 171KB）を送り始めるし、静的書き出しでは動かない。
 */
export function PublicDashboardBody({ view }: { view: PublicView }) {
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{view.title}</h1>
        {view.note && <p className="text-sm text-muted-foreground">{view.note}</p>}
      </div>

      {view.params.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {view.params.map((p) => (
            <span key={p.label}>
              <span className="text-muted-foreground">{p.label}: </span>
              {p.value || "すべて"}
            </span>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {view.tiles.map((t, i) => (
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

      {view.tiles.length === 0 && (
        <p className="text-sm text-muted-foreground">公開できるウィジェットがありません。</p>
      )}
      {view.hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          このページには集計だけを載せています。個人が特定されうる一覧（{view.hidden} 件）は公開していません。
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {new Date(view.snapshotAt).toLocaleString("ja-JP", {
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}
        現在の集計です。以降の変化は反映されません。
      </p>
    </div>
  );
}
