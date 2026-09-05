import { NextResponse } from "next/server";
import {
  readFoldersConfig,
  createFolder,
  deleteFolder,
  moveFolder,
  assignDefToFolder,
} from "@/lib/repository/folders";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json(await readFoldersConfig());
}

export async function POST(req: Request) {
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  if (!name?.trim())
    return NextResponse.json({ error: "name required" }, { status: 400 });
  await createFolder(name);
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request) {
  const { defPath, folder } = (await req.json().catch(() => ({}))) as {
    defPath?: string;
    folder?: string;
  };
  if (!defPath)
    return NextResponse.json({ error: "defPath required" }, { status: 400 });
  await assignDefToFolder(defPath, folder ?? "");
  return NextResponse.json({ ok: true });
}

export async function PUT(req: Request) {
  const { source, targetParent } = (await req.json().catch(() => ({}))) as {
    source?: string;
    targetParent?: string;
  };
  if (!source)
    return NextResponse.json({ error: "source required" }, { status: 400 });
  await moveFolder(source, targetParent ?? "");
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  if (!name)
    return NextResponse.json({ error: "name required" }, { status: 400 });
  await deleteFolder(name);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);
