import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { runConnection } from "@/lib/connections/engine";
import { errorResponse, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/connections/<id>/run → 保存済みコネクションの同期を実行する。 */
async function postRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const reg = await loadRegistry();
  const def = reg.connections.find((c) => c.id === id);
  if (!def) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const result = await runConnection(reg, def);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    // 締めた期に書き込もうとした同期はここで 409 になる
    return errorResponse(e);
  }
}

export const POST = withRoute(postRoute);
