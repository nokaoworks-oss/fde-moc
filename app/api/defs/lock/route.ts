import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation } from "@/lib/api/with-validation";
import { loadRegistry, setEditLock } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 締めの一覧。 */
export async function GET() {
  return NextResponse.json({ locks: (await loadRegistry()).editLocks });
}

const body = z.object({
  dataset: z.string().min(1),
  label: z.string().min(1),
  column: z.string().min(1),
  /** 空文字なら締めを解除する。 */
  until: z.string(),
  reason: z.string().optional(),
});

/** 締めの設定・解除。 */
export const POST = withValidation(body, async (data) => {
  await setEditLock(data);
  return NextResponse.json({ ok: true });
});
