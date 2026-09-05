import { NextResponse } from "next/server";
import { listChanges } from "@/lib/datasets/history";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 変更履歴（?dataset= / ?key= / ?limit= で絞り込み）。 */
async function getRoute(req: Request) {
  const q = new URL(req.url).searchParams;
  const changes = await listChanges({
    datasetId: q.get("dataset") ?? undefined,
    key: q.get("key") ?? undefined,
    limit: Number(q.get("limit")) || undefined,
  });
  return NextResponse.json({ changes });
}

export const GET = withRoute(getRoute);
