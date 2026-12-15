"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ColumnMenu } from "@/components/column-menu";
import { ActiveFilters } from "@/components/active-filters";
import type { LoadValues } from "@/components/value-filter";
import { ColumnStatsPanel } from "@/components/list-state";
import { withStat, type ColumnDef, type ListQuery } from "@/lib/ontology/list-query";
import type { ColumnStats } from "@/lib/ontology/list-stats";
import { applyListQuery, columnValues, localColumnStats } from "@/lib/table/query";
import { countText } from "@/lib/table/count";

const MIN_HEIGHT = 240;

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

const HEAD = "sticky top-0 z-10 bg-background";

export type DataTableColumn = {
  key: string;
  header: ReactNode;
  attr?: ColumnDef;
  headerAfter?: ReactNode;
  headerSub?: ReactNode;
  headClassName?: string;
  className?: string;
};

export type QueryControl = {
  query: ListQuery;
  onChange: (q: ListQuery, hash?: string) => void;
  loadValues: LoadValues;
  stats?: ColumnStats | null;
};

export type MoreRows = { remaining: number; href?: string; onMore?: () => void };

const PAGE = 50;

export function DataTable<R>({
  columns,
  rows: loaded,
  cell,
  rowKey,
  onRowClick,
  rowClassName,
  empty,
  max,
  control,
  local,
  cellValue,
  more,
}: {
  columns: DataTableColumn[];
  rows: R[];
  cell: (row: R, column: DataTableColumn) => ReactNode;
  rowKey: (row: R, index: number) => string | number;
  onRowClick?: (row: R) => void;
  rowClassName?: (row: R) => string | undefined;
  control?: QueryControl;
  local?: boolean;
  cellValue?: (row: R, key: string) => unknown;
  empty?: ReactNode;
  more?: MoreRows;
  max?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [maxH, setMaxH] = useState<number | undefined>(undefined);

  const [localQuery, setLocalQuery] = useState<ListQuery>({ filters: [] });
  const [page, setPage] = useState(PAGE);
  const defs = useMemo(() => columns.flatMap((c) => (c.attr ? [c.attr] : [])), [columns]);
  const get = (r: R, k: string) => (cellValue ? cellValue(r, k) : (r as Record<string, unknown>)[k]);
  const matched = useMemo(
    () =>
      local && defs.length > 0
        ? (applyListQuery(loaded as Record<string, unknown>[], defs, localQuery, (r, k) => get(r as R, k)) as R[])
        : loaded,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, local, defs, localQuery],
  );
  const rows = local ? matched.slice(0, page) : matched;
  const localStats = useMemo(() => {
    const col = local ? defs.find((d) => d.name === localQuery.stat) : undefined;
    return col ? localColumnStats(matched as Record<string, unknown>[], col, (r, k) => get(r as R, k)) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matched, local, defs, localQuery.stat]);
  const ctl: QueryControl | undefined =
    control ??
    (local && defs.length > 0
      ? {
          query: localQuery,
          onChange: (q) => {
            setLocalQuery(q);
            setPage(PAGE);
          },
          loadValues: (attribute, search, others) =>
            Promise.resolve(
              columnValues(loaded as Record<string, unknown>[], defs, attribute, others, search, (r, k) =>
                get(r as R, k),
              ),
            ),
          stats: localStats,
        }
      : undefined);
  const remaining = local ? matched.length - rows.length : (more?.remaining ?? 0);
  const moreRows: MoreRows | undefined =
    remaining > 0
      ? local
        ? { remaining, onMore: () => setPage((n) => n + PAGE) }
        : more
      : undefined;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || max) return;
    const fit = () => {
      const sp = scrollParent(el);
      const view = sp ? sp.clientHeight : window.innerHeight;
      const top = sp
        ? el.getBoundingClientRect().top - sp.getBoundingClientRect().top + sp.scrollTop
        : el.getBoundingClientRect().top + window.scrollY;
      setMaxH(Math.max(MIN_HEIGHT, view - top - 16));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [rows.length, max]);

  const filtered = Boolean(ctl) && (ctl!.query.sort || ctl!.query.filters.length > 0);
  const count = local && (
    <p className="text-xs text-muted-foreground">
      {countText(Boolean(ctl && ctl.query.filters.length > 0), loaded.length, matched.length, rows.length)}
    </p>
  );
  const chips = ctl && filtered && (
    <ActiveFilters columns={defs} query={ctl.query} onChange={(q) => ctl.onChange(q)} />
  );
  const statColumn = ctl?.stats ? defs.find((d) => d.name === ctl.query.stat) : undefined;
  const statsPanel = ctl && ctl.stats && statColumn && (
    <ColumnStatsPanel
      column={statColumn}
      stats={ctl.stats}
      scope={ctl.query.filters.length > 0 ? "絞り込み後の行" : local ? "すべての行" : "見える行すべて"}
      onClose={() => ctl.onChange(withStat(ctl.query, undefined))}
    />
  );
  const moreLink = moreRows && (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      {moreRows.href ? (
        <Link href={moreRows.href} className="rounded-full border px-2.5 py-0.5 transition-colors hover:bg-accent">
          さらに {Math.min(PAGE, moreRows.remaining).toLocaleString("ja-JP")} 件
        </Link>
      ) : (
        <button
          type="button"
          onClick={moreRows.onMore}
          className="rounded-full border px-2.5 py-0.5 transition-colors hover:bg-accent"
        >
          さらに {Math.min(PAGE, moreRows.remaining).toLocaleString("ja-JP")} 件
        </button>
      )}
    </div>
  );

  if (rows.length === 0) {
    return (
      <div className="space-y-2">
        {count}
        {chips}
        <p className="text-sm text-muted-foreground py-8 text-center">
          {ctl && ctl.query.filters.length > 0
            ? "絞り込みに当てはまる行がありません。上の絞り込みを外すと、もとの一覧に戻ります。"
            : (empty ?? "データがありません。")}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
    {count}
    {chips}
    {}
    <div
      ref={box}
      className={`rounded-lg border overflow-auto ${max ?? "max-h-[70vh]"}`}
      style={!max && maxH ? { maxHeight: maxH } : undefined}
    >
      <Table containerClassName="overflow-visible">
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c.key} className={`${HEAD} ${c.headClassName ?? ""}`}>
                {ctl && c.attr ? (
                  <div className="flex flex-col gap-0.5 py-1">
                    <span className="inline-flex items-center gap-1.5">
                      <ColumnMenu
                        attr={c.attr}
                        query={ctl.query}
                        onChange={ctl.onChange}
                        loadValues={ctl.loadValues}
                      />
                      {c.headerAfter}
                    </span>
                    {c.headerSub}
                  </div>
                ) : (
                  c.header
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow
              key={rowKey(r, i)}
              className={`${onRowClick ? "cursor-pointer" : ""} ${rowClassName?.(r) ?? ""}`}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
            >
              {columns.map((c) => (
                <TableCell key={c.key} className={c.className}>
                  {cell(r, c)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    {moreLink}
    {statsPanel}
    </div>
  );
}
