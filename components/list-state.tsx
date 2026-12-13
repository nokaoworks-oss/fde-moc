import Link from "next/link";
import { X } from "lucide-react";
import type { ObjectDef } from "@/lib/ontology/schema";
import type { ColumnStats } from "@/lib/accounts/context";
import { BarChart, ColumnChart } from "@/components/charts";
import {
  STATS_ANCHOR,
  filterText,
  listHref,
  withStat,
  withoutFilter,
  withoutFilters,
  withoutSort,
  type ListQuery,
} from "@/lib/ontology/list-query";

/**
 * 一覧にいま掛かっている並び替え・絞り込み（server component）。
 * **掛かっていることを必ず見せる** ―― 見えないと、絞ったあとの件数を「全部」と読み違える。
 * 1 つずつ外すリンクと、まとめて外すリンクを出す（どれも URL を変えるだけ）。
 */
export function ActiveListState({ def, query }: { def: ObjectDef; query: ListQuery }) {
  if (!query.sort && query.filters.length === 0) return null;
  const chip = "inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs";
  const sortLabel = query.sort
    ? def.attributes.find((a) => a.name === query.sort?.attribute)?.label
    : undefined;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {query.sort && (
        <span className={chip}>
          並び: {sortLabel ?? query.sort.attribute}（{query.sort.dir === "asc" ? "昇順" : "降順"}）
          <Link href={listHref(def.type, withoutSort(query))} aria-label="並び替えを解除">
            <X className="size-3" />
          </Link>
        </span>
      )}
      {query.filters.map((f, i) => (
        <span key={`${f.attribute}:${f.op}:${f.value}:${i}`} className={chip}>
          {filterText(f, def)}
          <Link href={listHref(def.type, withoutFilter(query, i))} aria-label="この絞り込みを解除">
            <X className="size-3" />
          </Link>
        </span>
      ))}
      {query.filters.length > 1 && (
        <Link
          href={listHref(def.type, withoutFilters(query))}
          className="text-xs text-muted-foreground underline underline-offset-2"
        >
          絞り込みをすべて解除
        </Link>
      )}
    </div>
  );
}

const fmt = (n: number | undefined) =>
  n === undefined ? "—" : n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });

/**
 * 1 つの列の統計値（server component）。**一覧の下**に出す。
 * 左に数字（件数・最小・最大など）、右にその分布のグラフ（値ごとの件数はグラフ側に出す）。
 *
 * 数える範囲は **一覧に出ている行と同じ**（権限で見えてよい行を、絞り込んだもの）。
 * 何の範囲かを見出しに書く。グラフは `components/charts.tsx`（フックを使わない共通部品）。
 */
export function ColumnStatsPanel({
  def,
  attribute,
  stats,
  query,
}: {
  def: ObjectDef;
  attribute: string;
  stats: ColumnStats;
  query: ListQuery;
}) {
  const attr = def.attributes.find((a) => a.name === attribute);
  if (!attr) return null;
  const unreadable = stats.readable === undefined ? 0 : stats.filled - stats.readable;
  const items: [string, string][] = [
    ["件数", `${fmt(stats.n)} 件`],
    ["入力あり", `${fmt(stats.filled)} 件`],
    ["未入力", `${fmt(stats.n - stats.filled)} 件`],
  ];
  if (attr.type === "number") {
    items.push(
      ["合計", fmt(stats.sum)],
      ["平均", fmt(stats.avg)],
      ["中央値", fmt(stats.median)],
      ["最小", fmt(stats.min as number | undefined)],
      ["最大", fmt(stats.max as number | undefined)],
    );
  } else {
    items.push(["値の種類", `${fmt(stats.kinds)} 種類`]);
    if (attr.type === "date")
      items.push(["最も古い", String(stats.min ?? "—")], ["最も新しい", String(stats.max ?? "—")]);
  }
  // 値がすべて 1 件ずつ（氏名・生年月日など）なら、棒を並べても分からないので、グラフにはしない。
  const repeats = stats.top?.some((t) => t.count > 1) ?? false;
  const chartTitle =
    attr.type === "number"
      ? "値の分布（区間ごとの件数）"
      : attr.type === "date"
        ? "年代ごとの件数"
        : `値ごとの件数${stats.top && stats.kinds > stats.top.length ? `（多い順に上位 ${stats.top.length} 種類）` : ""}`;
  return (
    <div id={STATS_ANCHOR} className="scroll-mt-4 space-y-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {attr.label} の統計値
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {query.filters.length > 0 ? "絞り込み後の行" : "見える行すべて"}
          </span>
        </h3>
        <Link
          href={listHref(def.type, withStat(query, undefined))}
          className="text-muted-foreground hover:text-foreground"
          aria-label="統計値を閉じる"
        >
          <X className="size-4" />
        </Link>
      </div>

      {/* 幅があれば左右に、狭ければ上下に（統計 → グラフ の順） */}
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
