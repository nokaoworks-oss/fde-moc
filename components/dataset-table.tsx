"use client";

import { useEffect, useMemo, useState } from "react";
import { Key, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import type { LoadValues } from "@/components/value-filter";
import { queryParams, type ListFilter, type ListQuery } from "@/lib/ontology/list-query";
import type { ColumnStats } from "@/lib/ontology/list-stats";
import { countText } from "@/lib/table/count";
import { rawCellText } from "@/lib/format";
import type { AttributeType } from "@/lib/ontology/schema";

const STEP = 50;

type Row = Record<string, unknown>;
type Loaded = { rows: Row[]; total: number; matched: number; stats: ColumnStats | null };

export function DatasetTable({
  datasetId,
  columns,
  keyColumn,
  editable,
  version,
  busy,
  typeLabel,
  onRemoveRow,
}: {
  datasetId: string;
  columns: { name: string; type: AttributeType }[];
  keyColumn?: string;
  editable: boolean;
  version: unknown;
  busy: boolean;
  typeLabel: Record<AttributeType, string>;
  onRemoveRow: (rowid: number) => void;
}) {
  const [query, setQuery] = useState<ListQuery>({ filters: [] });
  const [limit, setLimit] = useState(STEP);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");

  const queryKey = queryParams(query).toString();
  useEffect(() => {
    let live = true;
    const sp = queryParams(query, { limit: String(limit) });
    fetch(`/api/datasets/${datasetId}/list?${sp}`)
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok) return setError(body.error ?? "表を読めませんでした");
        setError("");
        setData(body);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "表を読めませんでした"));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId, queryKey, limit, version]);

  const loadValues: LoadValues = async (attribute, search, others: ListFilter[], signal) => {
    const sp = queryParams({ filters: others }, { attr: attribute });
    if (search.trim()) sp.set("q", search.trim());
    const res = await fetch(`/api/datasets/${datasetId}/values?${sp}`, { signal });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    return body;
  };

  const cols: DataTableColumn[] = useMemo(
    () => [
      ...columns.map((c) => ({
        key: c.name,
        header: c.name,
        attr: { name: c.name, label: c.name, type: c.type },
        headerAfter: c.name === keyColumn ? <Key className="size-3 text-primary shrink-0" /> : undefined,
        headerSub: (
          <Badge variant="secondary" className="text-[10px] w-fit">
            {typeLabel[c.type]}
          </Badge>
        ),
        headClassName: "min-w-[120px] h-auto",
      })),
      ...(editable ? [{ key: "__remove", header: "", headClassName: "w-8 h-auto", className: "w-8" }] : []),
    ],
    [columns, keyColumn, editable, typeLabel],
  );

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">読み込み中…</p>;
  const filtered = query.filters.length > 0;

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {countText(filtered, data.total, data.matched, data.rows.length)}
      </p>
      <DataTable
        columns={cols}
        rows={data.rows}
        rowKey={(r) => String(r.__rowid)}
        cell={(r, c) =>
          c.key === "__remove" ? (
            <button
              onClick={() => onRemoveRow(Number(r.__rowid))}
              disabled={busy}
              className="text-muted-foreground hover:text-destructive"
              aria-label="行を削除"
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : (
            rawCellText(r[c.key])
          )
        }
        empty="行がありません。"
        control={{
          query,
          onChange: (q) => {
            setQuery(q);
            setLimit(STEP);
          },
          loadValues,
          stats: data.stats,
        }}
        more={{
          remaining: Math.max(0, data.matched - data.rows.length),
          onMore: () => setLimit((n) => n + STEP),
        }}
      />
    </div>
  );
}
