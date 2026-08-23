import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { runConnection } from "@/lib/connections/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/connections/<id>/run → 保存済みコネクションの同期を実行する。 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const reg = await loadRegistry();
  const def = reg.connections.find((c) => c.id === id);
  if (!def) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const result = await runConnection(reg, def);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "同期に失敗しました" },
      { status: 422 },
    );
  }
}
