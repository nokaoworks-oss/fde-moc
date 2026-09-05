import { NextResponse } from "next/server";
import { listFolders, createFolder, deleteFolder } from "@/lib/datasets/store";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET → 保持しているフォルダ一覧（空フォルダを含む）。 */
async function getRoute() {
  return NextResponse.json({ folders: await listFolders() });
}

/** POST { path } → フォルダを作成（祖先も作成）。 */
async function postRoute(req: Request) {
  const { path } = (await req.json().catch(() => ({}))) as { path?: string };
  if (!path || !path.trim())
    return NextResponse.json({ error: "path required" }, { status: 400 });
  await createFolder(path);
  return NextResponse.json({ ok: true });
}

/** DELETE ?path= → 空フォルダを削除。 */
async function deleteRoute(req: Request) {
  const path = new URL(req.url).searchParams.get("path");
  if (!path) return NextResponse.json({ error: "path required" }, { status: 400 });
  const r = await deleteFolder(path);
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
export const DELETE = withRoute(deleteRoute);
