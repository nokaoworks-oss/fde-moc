import { notFound } from "next/navigation";
import { KvChartView, type KvData } from "@/components/charts";
import { publicView } from "@/lib/publish/page";
import type { ChartViz } from "@/lib/ontology/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 公開ダッシュボード。鍵は URL にしか無い（画面にも出さない）。
 *
 * **出すのは公開した時点の写し。** 開くたびに計算し直さないので、管理者が
 * 件数を確かめて承認した中身が、データの入れ替わりで静かに変わることがない。
 * 代わりに「いつ時点か」を必ず出す ―― 止まった数字を日付無しで出さない。
 *
 * **クライアント JS を 1 行も送らない。** 災害時に住民が細い回線のスマホで開くので、
 * React の土台を送るだけで数秒かかる（職員向け画面は約 600KB）。グラフは
 * `components/charts.tsx` の純粋な SVG なのでサーバで描ける。絞り込みは
 * 素の `<form method="get">` ―― JS が無くても動く。
 *
 * ここに `"use client"` の部品を足さないこと。1 つ足した瞬間に土台ごと送り始める。
 *
 * 無い鍵・止めた公開・消えたアプリは `notFound()`（＝ 404）。200 で空のページを
 * 出すと「中身が無い」と「公開されていない」が区別できない。
 */
export default async function PublicDashboardPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  const view = await publicView(key);
  if (!view) notFound();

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
