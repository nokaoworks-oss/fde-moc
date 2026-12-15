"use client";

import { X } from "lucide-react";
import {
  filterText,
  withoutFilter,
  withoutFilters,
  withoutSort,
  type ColumnDef,
  type ListQuery,
} from "@/lib/ontology/list-query";

export function ActiveFilters({
  columns,
  query,
  onChange,
}: {
  columns: readonly ColumnDef[];
  query: ListQuery;
  onChange: (q: ListQuery) => void;
}) {
  if (!query.sort && query.filters.length === 0) return null;
  const chip = "inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs";
  const sortLabel = query.sort
    ? columns.find((a) => a.name === query.sort?.attribute)?.label
    : undefined;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {query.sort && (
        <span className={chip}>
          並び: {sortLabel ?? query.sort.attribute}（{query.sort.dir === "asc" ? "昇順" : "降順"}）
          <button type="button" onClick={() => onChange(withoutSort(query))} aria-label="並び替えを解除">
            <X className="size-3" />
          </button>
        </span>
      )}
      {query.filters.map((f, i) => (
        <span key={`${f.attribute}:${f.op}:${f.value}:${i}`} className={chip}>
          {filterText(f, { attributes: columns })}
          <button type="button" onClick={() => onChange(withoutFilter(query, i))} aria-label="この絞り込みを解除">
            <X className="size-3" />
          </button>
        </span>
      ))}
      {query.filters.length > 1 && (
        <button
          type="button"
          onClick={() => onChange(withoutFilters(query))}
          className="text-xs text-muted-foreground underline underline-offset-2"
        >
          絞り込みをすべて解除
        </button>
      )}
    </div>
  );
}
