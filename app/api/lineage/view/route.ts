import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { buildLineage } from "@/lib/lineage/graph";
import { withRoute } from "@/lib/api/with-validation";
import { currentAccess } from "@/lib/accounts/context";
import { canOpen, canOpenLineageView } from "@/lib/accounts/scope";
import { stripRawDetail } from "@/lib/lineage/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * データ来歴ファイル 1 本。業務担当者が「この数字はどこから来たか」を見る口。
 *
 * **絞り込みは必ずここで行う**（画面側で絞らない）。全体図を返してから
 * 画面で隠すと、通信をのぞけば全部見えてしまう。
 *
 * `id` を付けずに呼ぶと、**その人に配られているファイルの一覧**だけを返す。
 */
async function getRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const [reg, access] = await Promise.all([loadRegistry(), currentAccess()]);
  // raw を持つ人は全体図を開けるので、切り出したファイルも当然開ける
  const raw = canOpen(access, "data:raw");
  const mine = reg.lineageViews.filter((v) => raw || canOpenLineageView(access, v.id));

  if (!id)
    return NextResponse.json({ views: mine.map((v) => ({ id: v.id, label: v.label })), raw });

  const view = mine.find((v) => v.id === id);
  // 「配られていない」と「無い」を分ける。無いものを 403 にすると、
  // 名前を変えただけで「権限が無い」と言われて、直し方が分からなくなる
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
  // 両端が残っている辺だけ。片端が落ちた辺を残すと、画面に行き先のない矢印が出る
  const edges = all.edges.filter((e) => keep.has(e.from) && keep.has(e.to));

  return NextResponse.json({
    view: { id: view.id, label: view.label, positions: view.positions },
    nodes: raw ? nodes : nodes.map(stripRawDetail),
    edges,
    raw,
  });
}

export const GET = withRoute(getRoute);
