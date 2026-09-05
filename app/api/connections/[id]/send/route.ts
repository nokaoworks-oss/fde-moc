import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { sendConnection } from "@/lib/connections/engine";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/connections/<id>/send → バインド先データセットの全行を外部システムへ送信する。 */
async function postRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const reg = await loadRegistry();
  const def = reg.connections.find((c) => c.id === id);
  if (!def) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const result = await sendConnection(def);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "送信に失敗しました" },
      { status: 422 },
    );
  }
}

export const POST = withRoute(postRoute);
