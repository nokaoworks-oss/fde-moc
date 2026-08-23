import { NextResponse } from "next/server";
import { readDefFile } from "@/lib/repository/tree";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?path=defs/... → 定義ファイルの中身（JSON テキスト）を返す。defs/ 配下の .json のみ。 */
export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get("path");
  if (!path) return NextResponse.json({ error: "path required" }, { status: 400 });
  try {
    const file = await readDefFile(path);
    return NextResponse.json({ ok: true, ...file });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "読み込みに失敗しました" },
      { status: 400 },
    );
  }
}
