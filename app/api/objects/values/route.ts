import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { parseListQuery } from "@/lib/ontology/list-query";
import { requireObject, visibleColumnValues } from "@/lib/accounts/context";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/objects/values?type=&attr=[&q=][&f=列:演算子:値 …]
 * → 一覧の列フィルターの選択肢（その列にある値と件数）。
 *
 * 表計算の「値の一覧から選ぶ」フィルターに使う。**見えてよい行だけ**で数える
 * （権限の外の行の値は出さない）。`f` は一覧の URL と同じ書き方で、
 * ほかの列の絞り込みを反映する（この列の「値の一覧」による絞り込みは外して返す）。
 */
async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type");
  const attr = sp.get("attr");
  if (!type || !attr) return NextResponse.json({ error: "type and attr required" }, { status: 400 });

  // 配られていない型は空で返さず止める（「無い」と「見せない」を区別する）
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
