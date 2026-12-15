import { loadRegistry } from "@/lib/defs/loader";
import { currentAccess, visibleList, visibleStats } from "@/lib/accounts/context";
import { parseListQuery, listHref } from "@/lib/ontology/list-query";
import { canReadObject } from "@/lib/accounts/scope";
import { NotPermitted } from "@/components/not-permitted";
import { OntologyGraphPanel } from "@/components/ontology-graph-panel";
import { SchemaTable } from "@/components/schema-table";
import { TriggerList } from "@/components/trigger-list";
import { AutoSubmitSelect } from "@/components/ui/pickers";
import { sourceLabel } from "@/lib/format";
import { countText } from "@/lib/table/count";
import { relationGraph } from "@/lib/ontology/relations";
import { IssueButton } from "@/components/issue-button";
import { ExportButtons } from "@/components/export-buttons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROWS_STEP = 50;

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

  const objects = reg.objects.filter((o) => canReadObject(access, o.type));

  const selected = type ? objects.find((o) => o.type === type) : undefined;
  const notGranted = Boolean(type) && !selected && reg.objects.some((o) => o.type === type);
  const missing = Boolean(type) && !selected && !notGranted;

  const limit = Math.min(Math.max(Number(rowsParam) || ROWS_STEP, ROWS_STEP), 5000);
  const { query, problems } = selected
    ? parseListQuery(sp, selected)
    : { query: { filters: [] }, problems: [] as string[] };
  const { rows, total, matched } = selected
    ? await visibleList(selected.type, query, limit, access)
    : { rows: [], total: 0, matched: 0 };
  const stats =
    selected && query.stat ? await visibleStats(selected.type, query.stat, query, access) : null;

  if (notGranted)
    return <NotPermitted message={`「${type}」はあなたの業務に配られていません。`} />;

  const graphLinks = objects.map((o) => ({
    type: o.type,
    label: o.label,
    links: o.links.map((l) => ({ name: l.name, label: l.label, to: l.to, cardinality: l.cardinality })),
  }));
  const drawn = selected ? relationGraph(graphLinks, selected.type)?.nodes.map((n) => n.id.replace(/^obj:/, "")) : [];
  const sizes = new Map(
    await Promise.all(
      (drawn ?? []).map(async (t) => {
        const o = objects.find((x) => x.type === t);
        return [t, o ? { rows: (await visibleList(t, { filters: [] }, 0, access)).total, columns: o.attributes.length } : undefined] as const;
      }),
    ),
  );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">オントロジー</h1>
          <IssueButton target="オントロジー" />
        </div>

      {}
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
        objects={graphLinks.map((o) => ({ ...o, size: sizes.get(o.type) }))}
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
                {}
                <span className="text-xs text-muted-foreground">
                  {countText(query.filters.length > 0, total, matched, rows.length)}
                </span>
              </div>
              <ExportButtons target={{ type: selected.type }} />
            </div>
            {}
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
          <SchemaTable
            objDef={selected}
            rows={rows}
            query={query}
            stats={stats}
            moreHref={`${listHref(selected.type, query)}&rows=${Math.min(limit + ROWS_STEP, 5000)}`}
            remaining={Math.max(0, matched - rows.length)}
          />
        </div>
      )}
    </div>
  );
}
