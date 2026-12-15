import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { buildLineage } from "@/lib/lineage/graph";
import { withRoute } from "@/lib/api/with-validation";
import { currentAccess } from "@/lib/accounts/context";
import { canOpen, canOpenLineageView } from "@/lib/accounts/scope";
import { stripRawDetail } from "@/lib/lineage/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const [reg, access] = await Promise.all([loadRegistry(), currentAccess()]);
  const raw = canOpen(access, "data:raw");
  const mine = reg.lineageViews.filter((v) => raw || canOpenLineageView(access, v.id));

  if (!id)
    return NextResponse.json({ views: mine.map((v) => ({ id: v.id, label: v.label })), raw });

  const view = mine.find((v) => v.id === id);
  if (!view) {
    const exists = reg.lineageViews.some((v) => v.id === id);
    return exists
      ? NextResponse.json(
          { error: "このデータ来歴ファイルは、あなたに配られていません。" },
          { status: 403 },
        )
      : NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const all = await buildLineage();
  const keep = new Set(view.nodeIds);
  const nodes = all.nodes.filter((n) => keep.has(n.id));
  const edges = all.edges.filter((e) => keep.has(e.from) && keep.has(e.to));

  return NextResponse.json({
    view: { id: view.id, label: view.label, positions: view.positions },
    nodes: raw ? nodes : nodes.map(stripRawDetail),
    edges,
    raw,
  });
}

export const GET = withRoute(getRoute);
