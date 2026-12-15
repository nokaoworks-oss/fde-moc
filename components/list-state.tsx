import { X } from "lucide-react";
import type { ColumnStats } from "@/lib/ontology/list-stats";
import { BarChart, ColumnChart } from "@/components/charts";
import { STATS_ANCHOR, type ColumnDef } from "@/lib/ontology/list-query";

const fmt = (n: number | undefined) =>
  n === undefined ? "—" : n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });

export function ColumnStatsPanel({
  column,
  stats,
  scope,
  onClose,
}: {
  column: ColumnDef;
  stats: ColumnStats;
  scope: string;
  onClose: () => void;
}) {
  const unreadable = stats.readable === undefined ? 0 : stats.filled - stats.readable;
  const items: [string, string][] = [
    ["件数", `${fmt(stats.n)} 件`],
    ["入力あり", `${fmt(stats.filled)} 件`],
    ["未入力", `${fmt(stats.n - stats.filled)} 件`],
  ];
  if (column.type === "number") {
    items.push(
      ["合計", fmt(stats.sum)],
      ["平均", fmt(stats.avg)],
      ["中央値", fmt(stats.median)],
      ["最小", fmt(stats.min as number | undefined)],
      ["最大", fmt(stats.max as number | undefined)],
    );
  } else {
    items.push(["値の種類", `${fmt(stats.kinds)} 種類`]);
    if (column.type === "date")
      items.push(["最も古い", String(stats.min ?? "—")], ["最も新しい", String(stats.max ?? "—")]);
  }
  const repeats = stats.top?.some((t) => t.count > 1) ?? false;
  const chartTitle =
    column.type === "number"
      ? "値の分布（区間ごとの件数）"
      : column.type === "date"
        ? "年代ごとの件数"
        : `値ごとの件数${stats.top && stats.kinds > stats.top.length ? `（多い順に上位 ${stats.top.length} 種類）` : ""}`;
  return (
    <div id={STATS_ANCHOR} className="scroll-mt-4 space-y-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {column.label} の統計値
          <span className="ml-2 text-xs font-normal text-muted-foreground">{scope}</span>
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground"
          aria-label="統計値を閉じる"
        >
          <X className="size-4" />
        </button>
      </div>

      {}
      <div className="grid gap-4 @2xl:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <dl className="text-sm">
            {items.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-2 border-b py-1">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {unreadable > 0 && (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
              数値として読めない値が {fmt(unreadable)} 件あります。合計・平均などは、読めた{" "}
              {fmt(stats.readable)} 件で計算しています（読めない値は数えていません）。
            </p>
          )}
        </div>

        <div className="min-w-0 space-y-2">
          <p className="text-xs text-muted-foreground">{chartTitle}</p>
          {stats.chart && stats.chart.data.length > 0 && (stats.chart.kind === "column" || repeats) ? (
            stats.chart.kind === "column" ? (
              <ColumnChart data={stats.chart.data} />
            ) : (
              <BarChart data={stats.chart.data} />
            )
          ) : (
            <p className="text-xs text-muted-foreground">
              {stats.chart && stats.chart.data.length > 0
                ? "すべての値が異なるため、グラフにしても 1 件ずつの棒になります。"
                : "グラフにできる値がありません。"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
