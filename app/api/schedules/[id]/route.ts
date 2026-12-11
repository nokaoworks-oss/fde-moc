import { NextResponse } from "next/server";
import { withRoute } from "@/lib/api/with-validation";
import { deleteScheduleDef } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function deleteRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await deleteScheduleDef(id);
  return NextResponse.json({ ok: true });
}

export const DELETE = withRoute(deleteRoute);
