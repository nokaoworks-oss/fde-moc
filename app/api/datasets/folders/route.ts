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

/** GET → 保持しているフォルダ一覧（空フォルダを含む）。 */
async function getRoute(req: Request) {
  const path = new URL(req.url).searchParams.get("contents");
  if (path) return countRoute(path);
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

/**
 * PUT { source, name } → 名前の変更／{ source, parent } → 別の親へ移動。
 *
 * どちらも中身（配下のフォルダとデータセット）を連れて動く。
 * 断る理由は本文で返して画面に出す ―― 黙って何もしないと、
 * 「操作したのに変わらない」を利用者に考えさせることになる。
 */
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

/**
 * DELETE ?path= → 空フォルダを削除。
 * ?contents=move を付けたときだけ、中身があっても削除する
 * （中のデータセットは消さずに 1 つ上へ移す）。
 */
async function deleteRoute(req: Request) {
  const url = new URL(req.url);
  const path = url.searchParams.get("path");
  if (!path) return NextResponse.json({ error: "path required" }, { status: 400 });
  const r = await deleteFolder(path, url.searchParams.get("contents") === "move");
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 400 });
  return NextResponse.json({ ok: true, moved: r.moved ?? 0 });
}

/** HEAD ?path= の代わり: GET ?contents= で中身の件数を返す（削除前の確認用）。 */
async function countRoute(path: string) {
  return NextResponse.json(await folderContents(path));
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
export const PUT = withRoute(putRoute);
export const DELETE = withRoute(deleteRoute);
