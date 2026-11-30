import { NextResponse } from "next/server";
import {
  readFoldersConfig,
  createFolder,
  deleteFolder,
  moveFolder,
  renameFolder,
  assignDefToFolder,
} from "@/lib/repository/folders";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json(await readFoldersConfig());
}

async function postRoute(req: Request) {
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  if (!name?.trim())
    return NextResponse.json({ error: "name required" }, { status: 400 });
  await createFolder(name);
  return NextResponse.json({ ok: true });
}

async function patchRoute(req: Request) {
  const { defPath, folder } = (await req.json().catch(() => ({}))) as {
    defPath?: string;
    folder?: string;
  };
  if (!defPath)
    return NextResponse.json({ error: "defPath required" }, { status: 400 });
  await assignDefToFolder(defPath, folder ?? "");
  return NextResponse.json({ ok: true });
}

/**
 * PUT { source, name } → 名前の変更／{ source, targetParent } → 別の親へ移動。
 * データセット側（app/api/datasets/folders）と同じ約束にしてある。
 */
async function putRoute(req: Request) {
  const { source, name, targetParent } = (await req.json().catch(() => ({}))) as {
    source?: string;
    name?: string;
    targetParent?: string;
  };
  if (!source)
    return NextResponse.json({ error: "source required" }, { status: 400 });
  const problem =
    name !== undefined
      ? await renameFolder(source, name)
      : await moveFolder(source, targetParent ?? "");
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  return NextResponse.json({ ok: true });
}

async function deleteRoute(req: Request) {
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  if (!name)
    return NextResponse.json({ error: "name required" }, { status: 400 });
  await deleteFolder(name);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
export const PUT = withRoute(putRoute);
export const DELETE = withRoute(deleteRoute);
export const PATCH = withRoute(patchRoute);
