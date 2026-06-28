import Link from "next/link";
import { loadRegistry } from "@/lib/defs/loader";
import { getObjects } from "@/lib/ontology/store";
import { cn } from "@/lib/utils";
import { OntologyGraph } from "@/components/ontology-graph";
import { SchemaTable } from "@/components/schema-table";
import { AddAttribute } from "@/components/add-attribute";
import { AddLink } from "@/components/add-link";
import { AddAction } from "@/components/add-action";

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
      <div>
        <h1 className="text-xl font-semibold tracking-tight">オントロジー</h1>
        <p className="text-muted-foreground text-sm mt-1">
          オブジェクトと関係。表の列は定義から自動生成され、属性追加に自動で追従します。
        </p>
      </div>

      <OntologyGraph selectedType={selected?.type} />

      <div className="flex flex-wrap gap-2">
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
      </div>

      {selected && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">
            {selected.label} の一覧
          </h2>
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
          </div>
          <SchemaTable objDef={selected} rows={rows} />
        </div>
      )}
    </div>
  );
}
