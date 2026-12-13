import Link from "next/link";
import { Search } from "lucide-react";
import { searchReadable } from "@/lib/ontology/search";
import { SEARCH_LIMIT } from "@/lib/ontology/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * オブジェクト横断検索。`<form method="get">` なので JS が無くても動き、
 * 戻る・共有（URL に検索語が入る）も効く。結果は権限の関門を通ったものだけ
 * （`searchReadable`）。
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const q = ((await searchParams).q ?? "").trim();
  const found = q ? await searchReadable(q) : null;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold tracking-tight">検索</h1>

      <form method="get" action="/search" className="flex flex-wrap items-center gap-2">
        <div className="relative w-96 max-w-full">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            name="q"
            defaultValue={q}
            autoComplete="off"
            placeholder="オブジェクトを横断検索…"
            className="h-9 w-full rounded-md border bg-background pl-8 pr-2 text-sm"
          />
        </div>
        <button type="submit" className="h-9 rounded-md border px-3 text-sm hover:bg-accent">
          検索
        </button>
      </form>

      {!found && (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          全オブジェクトの属性値から、部分一致で探します。
        </p>
      )}

      {found && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {found.results.length === 0
              ? `「${q}」に当てはまるオブジェクトはありません`
              : `「${q}」に当てはまるオブジェクト: ${found.results.length} 件`}
            {found.capped && (
              <span>
                {" "}
                （先頭 {SEARCH_LIMIT} 件までを調べています。語を足して絞ってください）
              </span>
            )}
          </p>
          {found.results.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {found.results.map((h) => (
                <li key={`${h.type}:${h.id}`}>
                  <Link
                    href={`/ontology/${h.type}/${h.id}`}
                    className="flex items-baseline gap-3 px-3 py-2 text-sm hover:bg-accent"
                  >
                    <span className="w-48 shrink-0 truncate text-xs text-muted-foreground">
                      {h.typeLabel}
                    </span>
                    <span className="min-w-0 truncate">{h.title}</span>
                    <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                      {h.id}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
