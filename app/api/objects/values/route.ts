import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { parseListQuery } from "@/lib/ontology/list-query";
import { requireObject, visibleColumnValues } from "@/lib/accounts/context";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type");
  const attr = sp.get("attr");
  if (!type || !attr) return NextResponse.json({ error: "type and attr required" }, { status: 400 });

  const access = await requireObject(type);
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return NextResponse.json({ error: `unknown type: ${type}` }, { status: 404 });
  if (!def.attributes.some((a) => a.name === attr))
    return NextResponse.json({ error: `unknown attribute: ${attr}` }, { status: 404 });

  const { query, problems } = parseListQuery({ f: sp.getAll("f") }, def);
  if (problems.length > 0) return NextResponse.json({ error: problems.join(" / ") }, { status: 400 });

  const result = await visibleColumnValues(type, attr, query, sp.get("q") ?? "", access);
  return NextResponse.json(result ?? { values: [], truncated: false });
}

export const GET = withRoute(getRoute);
