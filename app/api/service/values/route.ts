import { NextResponse } from "next/server";
import { z } from "zod";
import { distinctOptions } from "@/lib/datasets/store";
import { condition } from "@/lib/ontology/schema";
import { withService } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({
  dataset: z.string().min(1),
  column: z.string().min(1),
  where: z.array(condition).default([]),
});

export const POST = withService(input, async (d) => {
  const rows = await distinctOptions(d.dataset, d.column, d.column, d.where);
  return NextResponse.json({ values: rows.map((r) => r.value) });
});
