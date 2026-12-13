import Link from "next/link";
import { loadRegistry } from "@/lib/defs/loader";
import { currentAccess, visibleList, visibleStats } from "@/lib/accounts/context";
import { parseListQuery, listHref } from "@/lib/ontology/list-query";
import { ActiveListState, ColumnStatsPanel } from "@/components/list-state";
import { canReadObject } from "@/lib/accounts/scope";
import { NotPermitted } from "@/components/not-permitted";
import { OntologyGraphPanel } from "@/components/ontology-graph-panel";
import { SchemaTable } from "@/components/schema-table";
import { TriggerList } from "@/components/trigger-list";
import { AutoSubmitSelect } from "@/components/ui/pickers";
import { sourceLabel } from "@/lib/format";
import { IssueButton } from "@/components/issue-button";
import { ExportButtons } from "@/components/export-buttons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 一覧の 1 ページ分。増やすときは「さらに見る」で ?rows= を伸ばす。 */
const ROWS_STEP = 50;

/**
 * 一覧の件数の文言。絞り込んでいるときは **全体の件数も併せて出す**
 * （「5 件」だけだと、全部で 5 件なのか、絞った結果が 5 件なのか分からない）。
 */
function countText(filtered: boolean, total: number, matched: number, shown: number): string {
  const n = (v: number) => v.toLocaleString("ja-JP");
  const head = filtered ? `絞り込み後 ${n(matched)} 件（全体 ${n(total)} 件）` : `全 ${n(total)} 件`;
  return matched > shown ? `${head}のうち ${n(shown)} 件を表示` : head;
}

export default async function OntologyPage({
  searchParams,
}: {
  searchParams: Promise<{
    type?: string;
    rows?: string;
    sort?: string;
    dir?: string;
    f?: string | string[];
    stat?: string;
  }>;
}) {
  const sp = await searchParams;
  const { type, rows: rowsParam } = sp;
  const reg = await loadRegistry();
  const access = await currentAccess();

  // **配られていない型は、名前も出さない。** 一覧に名前が並ぶと、どんな業務が
  // 動いているかが配っていない人にも分かるし、押せば断られるだけの札が増える。
  const objects = reg.objects.filter((o) => canReadObject(access, o.type));

  // **名指しした型が無いとき、別の型で代用しない。** 代用すると、消された型への
  // リンクを開いた人が、自分が頼んだ型だと思ったまま別の業務のデータを読む
  // （`computeDashboard` で同じ欠陥を踏んだ）。
  // **何も指定していないなら、何も開かない。** 以前は先頭の型を勝手に開いていたが、
  // それだと画面を開いただけで 1 つめの型の行が 50 件描かれる（HTML が 238KB あった）。
  // 見たい型を選んでから中身を出す ―― 型が増えるほど、開くだけで重くなるのを避ける。
  const selected = type ? objects.find((o) => o.type === type) : undefined;
  // 「配られていない」と「存在しない」は分けて伝える ―― 一緒にすると、
  // 利用者も管理者も直し方を取り違える。
  const notGranted = Boolean(type) && !selected && reg.objects.some((o) => o.type === type);
  const missing = Boolean(type) && !selected && !notGranted;

  // **一覧は全行を読まない。** 43 件で HTML が 232KB だったので、1 万件なら
  // 数十 MB になる ―― 災害の規模が大きいほど開けなくなる、という最悪の壊れ方。
  // 「さらに見る」は URL（?rows=）でやる。JS 無しで動き、戻る・共有も効く。
  // 行の範囲（業務ごとの絞り込み）もここで効かせる ―― この画面だけ素通しだと、
  // 絞って配った意味が無くなる。
  const limit = Math.min(Math.max(Number(rowsParam) || ROWS_STEP, ROWS_STEP), 5000);
  // 並び替え・絞り込み・統計値は URL から。読めなかったものは黙って捨てず、画面に挙げる。
  const { query, problems } = selected
    ? parseListQuery(sp, selected)
    : { query: { filters: [] }, problems: [] as string[] };
  const { rows, total, matched } = selected
    ? await visibleList(selected.type, query, limit, access)
    : { rows: [], total: 0, matched: 0 };
  const stats =
    selected && query.stat ? await visibleStats(selected.type, query.stat, query, access) : null;

  // 権限で止めたことは例外で投げない（本番では文言が伏せられ「壊れた」と
  // 区別できなくなる）。描いて伝える。
  if (notGranted)
    return <NotPermitted message={`「${type}」はあなたの業務に配られていません。`} />;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">オントロジー</h1>
          <IssueButton target="オントロジー" />
        </div>

      {/*
        **型を全部並べない。** 50 個ある作業空間では、札の列だけで画面が埋まる。
        選ぶところはたたみ、総数だけ見せる（たたむと何件あるか分からなくなるので）。
        `<form method="get">` なので JS が無くても動き、戻るも共有も効く
        ―― 一覧の「さらに見る」を `?rows=` にしてあるのと同じ構え。
      */}
      <form method="get" action="/ontology" className="flex flex-wrap items-center gap-2">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">開くテーブル</span>
          <AutoSubmitSelect
            name="type"
            value={selected?.type ?? ""}
            options={objects.map((o) => ({ value: o.type, label: o.label }))}
          />
        </label>
        <span className="text-xs text-muted-foreground">全 {objects.length} 件</span>
      </form>

      <OntologyGraphPanel
        objects={objects.map((o) => ({
          type: o.type,
          label: o.label,
          links: o.links.map((l) => ({
            name: l.name,
            label: l.label,
            to: l.to,
            cardinality: l.cardinality,
          })),
        }))}
        selectedType={selected?.type ?? ""}
      />

      {missing && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          指定された型「{type}」は見つかりません（削除された、または名前が変わった
          可能性があります）。上の一覧から選び直してください。
        </p>
      )}

      {objects.length === 0 && (
        <p className="text-sm text-muted-foreground">
          まだテーブルがありません。データセットをオブジェクト化すると、ここに並びます。
        </p>
      )}

      {objects.length > 0 && !selected && !missing && (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          上からテーブルを選ぶと、そのテーブルの属性・関係・アクションと、登録されている行を表示します。
        </p>
      )}

      {selected && (
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className="text-sm font-medium text-muted-foreground">
                  {selected.label} の一覧
                </h2>
                {/* 件数は表の上に出す。下に置くと、表を見終わるまで総数が分からない。 */}
                <span className="text-xs text-muted-foreground">
                  {countText(query.filters.length > 0, total, matched, rows.length)}
                </span>
              </div>
              <ExportButtons target={{ type: selected.type }} />
            </div>
            {/* どの話から生まれた型か。定義に記録してあるのに、どの画面も読んでいなかった */}
            {sourceLabel(selected.source) && (
              <p className="text-xs text-muted-foreground mt-0.5">
                要件マップ「{sourceLabel(selected.source)}」から
                {selected.source?.text && selected.source.text !== selected.label && (
                  <span>（取り込んだ時点の呼び名: {selected.source.text}）</span>
                )}
              </p>
            )}
          </div>
          {problems.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
              {problems.map((m) => (
                <p key={m}>{m}。この条件は使わずに表示しています。</p>
              ))}
            </div>
          )}
          <ActiveListState def={selected} query={query} />
          <TriggerList
            triggers={reg.triggers
              .filter((t) => t.on.object === selected.type)
              .map((t) => {
                const e = t.effect;
                const effectLabel =
                  e.kind === "action"
                    ? reg.actions.find((a) => a.id === e.action)?.label ?? e.action
                    : reg.flows.find((f) => f.id === e.flow)?.label ?? e.flow;
                return { id: t.id, label: t.label, event: t.on.on, effectLabel };
              })}
          />
          <SchemaTable objDef={selected} rows={rows} query={query} />
          {matched > rows.length && (
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <Link
                href={`${listHref(selected.type, query)}&rows=${Math.min(limit + ROWS_STEP, 5000)}`}
                className="rounded-full border px-2.5 py-0.5 transition-colors hover:bg-accent"
              >
                さらに {Math.min(ROWS_STEP, matched - rows.length).toLocaleString("ja-JP")} 件
              </Link>
            </div>
          )}
          {/* 統計値は一覧の下。上に出すと、押したのに表の位置がずれて、表が画面の下へ押し出される */}
          {stats && query.stat && (
            <ColumnStatsPanel def={selected} attribute={query.stat} stats={stats} query={query} />
          )}
        </div>
      )}
    </div>
  );
}
