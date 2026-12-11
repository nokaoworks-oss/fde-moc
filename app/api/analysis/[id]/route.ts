import { NextResponse } from "next/server";
import { deleteContourDef } from "@/lib/defs/loader";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DELETE /api/analysis/<id> → 分析ボード定義を削除する。 */
async function deleteRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await deleteContourDef(id);
  return NextResponse.json({ ok: true });
}

export const DELETE = withRoute(deleteRoute);
