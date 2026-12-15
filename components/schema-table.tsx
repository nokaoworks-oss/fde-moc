"use client";

import { useRouter } from "next/navigation";
import type { ObjectDef } from "@/lib/ontology/schema";
import { listHref, type ListQuery } from "@/lib/ontology/list-query";
import { DataTable, type DataTableColumn, type QueryControl } from "@/components/data-table";
import type { LoadValues } from "@/components/value-filter";
import type { ColumnStats } from "@/lib/ontology/list-stats";
import { cellText } from "@/lib/format";

type Row = { id: string; attrs: Record<string, unknown> };

export function SchemaTable({
  objDef,
  rows,
  query,
  stats,
  moreHref,
  remaining,
}: {
  objDef: ObjectDef;
  rows: Row[];
  query: ListQuery;
  stats: ColumnStats | null;
  moreHref: string;
  remaining: number;
}) {
  const router = useRouter();

  const loadValues: LoadValues = async (attribute, search, others, signal) => {
    const sp = new URLSearchParams({ type: objDef.type, attr: attribute });
    if (search.trim()) sp.set("q", search.trim());
    for (const f of others) sp.append("f", `${f.attribute}:${f.op}:${f.value}`);
    const res = await fetch(`/api/objects/values?${sp}`, { signal });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    return body;
  };
  const control: QueryControl = {
    query,
    onChange: (q, hash) => router.push(listHref(objDef.type, q, hash)),
    loadValues,
    stats,
  };

  const columns: DataTableColumn[] = [
    {
      key: "__id",
      header: "ID",
      headClassName: "w-24 text-muted-foreground",
      className: "font-mono text-xs text-muted-foreground",
    },
    ...objDef.attributes.map((a) => ({
      key: a.name,
      header: a.label,
      attr: a,
      headerAfter: a.pii ? <span className="text-[10px] text-muted-foreground">●</span> : undefined,
    })),
  ];
  const attrOf = new Map(objDef.attributes.map((a) => [a.name, a]));

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      onRowClick={(r) => router.push(`/ontology/${objDef.type}/${r.id}`)}
      cell={(r, c) => (c.key === "__id" ? r.id : cellText(attrOf.get(c.key), r.attrs[c.key]))}
      control={control}
      more={{ remaining, href: moreHref }}
      empty="データがありません。右上の「取込を実行」を押してください。"
    />
  );
}
