import { NextResponse } from "next/server";
import { datasetSource } from "@/lib/datasets/store";
import { parseListQuery } from "@/lib/ontology/list-query";
import { columnValues } from "@/lib/ontology/list-stats";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  const attr = sp.get("attr");
  if (!attr) return NextResponse.json({ error: "attr required" }, { status: 400 });
  const found = await datasetSource(id);
  if (!found) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { src, run } = found;
  if (!src.columns.some((c) => c.name === attr))
    return NextResponse.json({ error: `unknown column: ${attr}` }, { status: 404 });

  const { query, problems } = parseListQuery({ f: sp.getAll("f") }, { attributes: src.columns });
  if (problems.length > 0) return NextResponse.json({ error: problems.join(" / ") }, { status: 400 });
  const result = await columnValues(run, src, attr, query.filters, sp.get("q") ?? "", undefined);
  return NextResponse.json(result ?? { values: [], truncated: false });
}

export const GET = withRoute(getRoute);
