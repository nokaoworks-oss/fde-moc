import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import {
  listSnapshots,
  createSnapshot,
  restoreSnapshot,
  deleteSnapshot,
} from "@/lib/storage/snapshot";
import { dataRoot } from "@/lib/storage/paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** バックアップ一覧（保存場所も返す＝どこを別ドライブに退避すればよいか分かるように） */
async function getRoute() {
  return NextResponse.json({ snapshots: await listSnapshots(), dataRoot: await dataRoot() });
}

const postBody = z.object({
  label: z.string().max(100).optional(),
  restore: z.string().optional(),
});

/** バックアップ作成、または restore 指定で復元 */
export const POST = withValidation(postBody, async (data) => {
  if (data.restore) {
    await restoreSnapshot(data.restore);
    return NextResponse.json({ ok: true, restored: data.restore });
  }
  return NextResponse.json({ ok: true, snapshot: await createSnapshot(data.label || "手動バックアップ") });
});

/** バックアップ削除（?id=） */
async function deleteRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await deleteSnapshot(id);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);

export const DELETE = withRoute(deleteRoute);
