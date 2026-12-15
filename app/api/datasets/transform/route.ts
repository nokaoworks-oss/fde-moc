import { NextResponse } from "next/server";
import { z } from "zod";
import { transformSpec, previewTransform, saveTransform } from "@/lib/datasets/transform";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  spec: transformSpec,
  name: z.string().optional(),
});

export const POST = withValidation(body, async ({ spec, name }) => {
  if (name && name.trim()) {
    const dataset = await saveTransform(spec, name.trim());
    return NextResponse.json({ ok: true, dataset });
  }
  return NextResponse.json(await previewTransform(spec));
});
