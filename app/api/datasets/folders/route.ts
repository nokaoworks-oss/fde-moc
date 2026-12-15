import { NextResponse } from "next/server";
import {
  listFolders,
  createFolder,
  deleteFolder,
  repathFolder,
  folderContents,
} from "@/lib/datasets/store";
import { renamedTo, movedTo } from "@/lib/folders/path";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request) {
  const path = new URL(req.url).searchParams.get("contents");
  if (path) return countRoute(path);
  return NextResponse.json({ folders: await listFolders() });
}

async function postRoute(req: Request) {
  const { path } = (await req.json().catch(() => ({}))) as { path?: string };
  if (!path || !path.trim())
    return NextResponse.json({ error: "path required" }, { status: 400 });
  await createFolder(path);
  return NextResponse.json({ ok: true });
}

async function putRoute(req: Request) {
  const { source, name, parent } = (await req.json().catch(() => ({}))) as {
    source?: string;
    name?: string;
    parent?: string;
  };
  if (!source) return NextResponse.json({ error: "source required" }, { status: 400 });
  if (name === undefined && parent === undefined)
    return NextResponse.json({ error: "name or parent required" }, { status: 400 });
  const to = name !== undefined ? renamedTo(source, name) : movedTo(source, parent ?? "");
  const r = await repathFolder(source, to);
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 400 });
  return NextResponse.json({ ok: true, path: to });
}

async function deleteRoute(req: Request) {
  const url = new URL(req.url);
  const path = url.searchParams.get("path");
  if (!path) return NextResponse.json({ error: "path required" }, { status: 400 });
  const r = await deleteFolder(path, url.searchParams.get("contents") === "move");
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 400 });
  return NextResponse.json({ ok: true, moved: r.moved ?? 0 });
}

async function countRoute(path: string) {
  return NextResponse.json(await folderContents(path));
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
export const PUT = withRoute(putRoute);
export const DELETE = withRoute(deleteRoute);
