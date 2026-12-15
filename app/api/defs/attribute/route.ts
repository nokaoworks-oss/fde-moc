import { NextResponse } from "next/server";
import { z } from "zod";
import { attributeDef } from "@/lib/ontology/schema";
import { applyOntologyDiff } from "@/lib/defs/apply";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  objectType: z.string().min(1),
  attribute: attributeDef,
});

export const POST = withValidation(body, async ({ objectType, attribute }) => {
  const applied = await applyOntologyDiff({
    addAttributes: [{ objectType, attribute: { ...attribute, origin: "manual" } }],
  });
  return NextResponse.json({ ok: true, applied });
});
