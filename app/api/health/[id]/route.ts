import { NextResponse } from "next/server";
import { withRoute } from "@/lib/api/with-validation";
import { deleteHealthCheckDef } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function deleteRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await deleteHealthCheckDef(id);
  return NextResponse.json({ ok: true });
}

export const DELETE = withRoute(deleteRoute);
