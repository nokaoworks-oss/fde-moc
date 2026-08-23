import { NextResponse } from "next/server";
import { deleteContourDef } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DELETE /api/contour/<id> → コンター定義を削除する。 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await deleteContourDef(id);
  return NextResponse.json({ ok: true });
}
