import { NextResponse } from "next/server";
import { z } from "zod";
import { connectionDef } from "@/lib/ontology/schema";
import { previewConnection } from "@/lib/connections/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ connection: connectionDef });

export const POST = withValidation(body, async ({ connection }) => {
  const preview = await previewConnection(connection);
  return NextResponse.json({ ok: true, ...preview });
});
