import Link from "next/link";
import { loadRegistry } from "@/lib/defs/loader";
import { currentAccess, visibleRowsPage } from "@/lib/accounts/context";
import { canReadObject } from "@/lib/accounts/scope";
import { NotPermitted } from "@/components/not-permitted";
import { OntologyGraphPanel } from "@/components/ontology-graph-panel";
import { SchemaTable } from "@/components/schema-table";
import { AddAttribute } from "@/components/add-attribute";
import { AddLink } from "@/components/add-link";
import { AddAction } from "@/components/add-action";
import { AddTrigger } from "@/components/add-trigger";
import { TriggerList } from "@/components/trigger-list";
import { AddObject } from "@/components/add-object";
import { AutoSubmitSelect } from "@/components/ui/pickers";
import { sourceLabel } from "@/lib/format";
import { IssueButton } from "@/components/issue-button";
import { ExportButtons } from "@/components/export-buttons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 一覧の 1 ページ分。増やすときは「さらに見る」で ?rows= を伸ばす。 */
const ROWS_STEP = 50;

export default async function OntologyPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; rows?: string }>;
}) {
  const { type, rows: rowsParam } = await searchParams;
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
  const { rows, total } = selected
    ? await visibleRowsPage(selected.type, limit, access)
    : { rows: [], total: 0 };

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
      />

      {/*
        **型を全部並べない。** 50 個ある作業空間では、札の列だけで画面が埋まる。
        選ぶところはたたみ、総数だけ見せる（たたむと何件あるか分からなくなるので）。
        `<form method="get">` なので JS が無くても動き、戻るも共有も効く
        ―― 一覧の「さらに見る」を `?rows=` にしてあるのと同じ構え。
      */}
      <form method="get" action="/ontology" className="flex flex-wrap items-center gap-2">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">開く型</span>
          <AutoSubmitSelect
            name="type"
            value={selected?.type ?? ""}
            options={objects.map((o) => ({ value: o.type, label: o.label }))}
          />
        </label>
        <span className="text-xs text-muted-foreground">全 {objects.length} 件</span>
        <AddObject />
      </form>

      {missing && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          指定された型「{type}」は見つかりません（削除された、または名前が変わった
          可能性があります）。上の一覧から選び直してください。
        </p>
      )}

      {objects.length === 0 && (
        <p className="text-sm text-muted-foreground">
          まだオブジェクト型がありません。「オブジェクト型を追加」から最初の型を作成してください。
        </p>
      )}

      {objects.length > 0 && !selected && !missing && (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          上から型を選ぶと、その型の属性・関係・アクションと、登録されている行を表示します。
        </p>
      )}

      {selected && (
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">
                {selected.label} の一覧
              </h2>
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
          <div className="flex flex-wrap gap-2">
            <AddAttribute objectType={selected.type} />
            <AddLink
              objectType={selected.type}
              objects={objects.map((o) => ({ type: o.type, label: o.label }))}
            />
            <AddAction
              objectType={selected.type}
              attributes={selected.attributes.map((a) => ({
                name: a.name,
                label: a.label,
                type: a.type,
                options: a.options,
              }))}
            />
            <AddTrigger
              objectType={selected.type}
              attributes={selected.attributes.map((a) => ({
                name: a.name,
                label: a.label,
                type: a.type,
                options: a.options,
              }))}
              effects={[
                ...reg.actions
                  .filter((a) => a.object === selected.type)
                  .map((a) => ({ value: `action:${a.id}`, label: `アクション: ${a.label}` })),
                ...reg.flows
                  .filter((f) => f.object === selected.type)
                  .map((f) => ({ value: `flow:${f.id}`, label: `フロー: ${f.label}` })),
              ]}
            />
          </div>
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
          <SchemaTable objDef={selected} rows={rows} />
          {total > rows.length && (
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>
                全 {total.toLocaleString("ja-JP")} 件のうち {rows.length.toLocaleString("ja-JP")}{" "}
                件を表示しています
              </span>
              <Link
                href={`/ontology?type=${selected.type}&rows=${Math.min(limit + ROWS_STEP, 5000)}`}
                className="rounded-full border px-2.5 py-0.5 transition-colors hover:bg-accent"
              >
                さらに {Math.min(ROWS_STEP, total - rows.length).toLocaleString("ja-JP")} 件
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
