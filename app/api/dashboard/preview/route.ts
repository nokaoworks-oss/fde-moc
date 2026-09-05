import { NextResponse } from "next/server";
import { dashboardTile, indexObjects } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { computeTile } from "@/lib/dashboard/compute";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 単一ウィジェット設定を実データで計算（保存前のライブプレビュー用）。 */
async function postRoute(req: Request) {
  const parsed = dashboardTile.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);
  if (!idx[parsed.data.object])
    return NextResponse.json({ error: "unknown object" }, { status: 400 });
  return NextResponse.json(await computeTile(parsed.data, idx));
}

export const POST = withRoute(postRoute);
