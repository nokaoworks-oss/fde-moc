import { notFound } from "next/navigation";
import { KvChartView, type KvData } from "@/components/charts";
import { publicView } from "@/lib/publish/page";
import type { ChartViz } from "@/lib/ontology/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 公開ダッシュボード。鍵は URL にしか無い（画面にも出さない）。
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
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { key } = await params;
  const sp = await searchParams;

  const chosen: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (k.startsWith("p_") && typeof v === "string") chosen[k.slice(2)] = v;
  }

  const view = await publicView(key, chosen);
  if (!view) notFound();

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{view.title}</h1>
        {view.note && <p className="text-sm text-muted-foreground">{view.note}</p>}
      </div>

      {view.params.length > 0 && (
        <form method="get" className="flex flex-wrap items-end gap-3">
          {view.params.map((p) => (
            <label key={p.name} className="flex flex-col gap-1 text-sm">
              <span className="text-xs text-muted-foreground">{p.label}</span>
              <select
                name={`p_${p.name}`}
                defaultValue={chosen[p.name] ?? p.value}
                className="h-9 rounded-md border bg-background px-2 text-sm"
              >
                {p.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="submit"
            className="h-9 rounded-md border bg-primary px-3 text-sm text-primary-foreground"
          >
            表示する
          </button>
        </form>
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
    </div>
  );
}
