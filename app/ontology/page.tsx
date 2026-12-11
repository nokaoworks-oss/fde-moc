import Link from "next/link";
import { loadRegistry } from "@/lib/defs/loader";
import { getObjects } from "@/lib/ontology/store";
import { cn } from "@/lib/utils";
import { OntologyGraph } from "@/components/ontology-graph";
import { SchemaTable } from "@/components/schema-table";
import { AddAttribute } from "@/components/add-attribute";
import { AddLink } from "@/components/add-link";
import { AddAction } from "@/components/add-action";
import { AddTrigger } from "@/components/add-trigger";
import { TriggerList } from "@/components/trigger-list";
import { AddObject } from "@/components/add-object";
import { sourceLabel } from "@/lib/format";
import { IssueButton } from "@/components/issue-button";
import { ExportButtons } from "@/components/export-buttons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function OntologyPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const { type } = await searchParams;
  const reg = await loadRegistry();
  const selected =
    reg.objects.find((o) => o.type === type) ?? reg.objects[0];
  const rows = selected ? await getObjects(selected.type) : [];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">オントロジー</h1>
          <IssueButton target="オントロジー" />
        </div>

      <OntologyGraph
        objects={reg.objects.map((o) => ({
          type: o.type,
          label: o.label,
          links: o.links.map((l) => ({
            name: l.name,
            label: l.label,
            to: l.to,
            cardinality: l.cardinality,
          })),
        }))}
        selectedType={selected?.type}
      />

      <div className="flex flex-wrap items-center gap-2">
        {reg.objects.map((o) => (
          <Link
            key={o.type}
            href={`/ontology?type=${o.type}`}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors",
              o.type === selected?.type
                ? "bg-primary text-primary-foreground border-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </Link>
        ))}
        <AddObject />
      </div>

      {reg.objects.length === 0 && (
        <p className="text-sm text-muted-foreground">
          まだオブジェクト型がありません。「オブジェクト型を追加」から最初の型を作成してください。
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
              objects={reg.objects.map((o) => ({ type: o.type, label: o.label }))}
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
        </div>
      )}
    </div>
  );
}
