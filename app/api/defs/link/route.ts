import { NextResponse } from "next/server";
import { z } from "zod";
import { linkDef } from "@/lib/ontology/schema";
import { addLinkToObject, loadRegistry } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  objectType: z.string().min(1),
  link: linkDef,
});

export const POST = withValidation(body, async ({ objectType, link }) => {
  const reg = await loadRegistry();
  const types = new Set(reg.objects.map((o) => o.type));
  if (!types.has(objectType) || !types.has(link.to)) {
    return NextResponse.json({ error: "unknown object type" }, { status: 400 });
  }

  const result = await addLinkToObject(objectType, link);
  return NextResponse.json({ ok: true, ...result });
});
