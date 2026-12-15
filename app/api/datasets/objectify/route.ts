import { NextResponse } from "next/server";
import { generateId } from "@/lib/utils";
import { z } from "zod";
import { writePipelineDef } from "@/lib/defs/loader";
import { runObjectify, type ObjectifyDef } from "@/lib/pipeline/objectify";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  label: z.string().min(1),
  source: z.string().min(1),
  target: z.string().regex(/^[a-z][a-z0-9_]*$/),
  targetLabel: z.string().optional(),
  idColumn: z.string().min(1),
  map: z
    .array(
      z.object({
        attribute: z.string().min(1),
        column: z.string().min(1),
        label: z.string().min(1).optional(),
      }),
    )
    .min(1),
  replace: z.boolean().optional(),
  linkMap: z
    .array(z.object({ link: z.string().min(1), column: z.string().min(1) }))
    .default([]),
});

export const POST = withValidation(body, async (data) => {
  const id = generateId("pl_");
  const def: ObjectifyDef = { kind: "objectify", id, replace: false, ...data };
  const result = await runObjectify(def);
  await writePipelineDef(def);
  return NextResponse.json({ ok: true, pipelineId: id, ...result });
});
