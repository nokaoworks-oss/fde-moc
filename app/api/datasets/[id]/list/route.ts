import { NextResponse } from "next/server";
import { datasetSource } from "@/lib/datasets/store";
import { hasListQuery, parseListQuery } from "@/lib/ontology/list-query";
import { listCountSql, listRowsSql } from "@/lib/ontology/list-sql";
import { columnStats } from "@/lib/ontology/list-stats";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  const found = await datasetSource(id);
  if (!found) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { meta, src, run } = found;

  const { query, problems } = parseListQuery(
    { sort: sp.get("sort") ?? undefined, dir: sp.get("dir") ?? undefined, stat: sp.get("stat") ?? undefined, f: sp.getAll("f") },
    { attributes: src.columns },
  );
  if (problems.length > 0) return NextResponse.json({ error: problems.join(" / ") }, { status: 400 });

  const raw = Number(sp.get("limit"));
  const limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 100_000) : 200;
  const count = async (filters: typeof query.filters) =>
    Number((await run(listCountSql(src, filters, undefined)))[0]?.v ?? 0);
  const [rows, total, matched, stats] = await Promise.all([
    run(listRowsSql(src, query, undefined, limit)),
    count([]),
    hasListQuery(query) ? count(query.filters) : Promise.resolve(null),
    query.stat ? columnStats(run, src, query.stat, query.filters, undefined) : Promise.resolve(null),
  ]);
  return NextResponse.json({ meta, rows, total, matched: matched ?? total, stats });
}

export const GET = withRoute(getRoute);
