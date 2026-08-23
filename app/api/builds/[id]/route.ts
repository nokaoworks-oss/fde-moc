import { NextResponse } from "next/server";
import { getBuild } from "@/lib/builds/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ビルド詳細（Build情報・ステージ・データセット別結果・ログ） */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const build = await getBuild(id);
  if (!build) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(build);
}
