import { NextResponse } from "next/server";
import { z } from "zod";
import { appendWithKey } from "@/lib/datasets/append";
import { withService } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({
  dataset: z.string().min(1),
  row: z.record(z.string().min(1), z.string()),
  key: z.object({ column: z.string().min(1), prefix: z.string() }).optional(),
  unique: z.array(z.string().min(1)).default([]),
});

export const POST = withService(input, async (d) => {
  const r = await appendWithKey({
    dataset: d.dataset,
    row: d.row,
    ...(d.key ? { key: d.key } : {}),
    unique: d.unique,
  });
  if (r.ok) return NextResponse.json({ ok: true, key: r.key });
  if ("taken" in r) return NextResponse.json({ taken: r.taken }, { status: 409 });
  return NextResponse.json({ error: r.error }, { status: 422 });
});
