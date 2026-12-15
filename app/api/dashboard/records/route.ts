import { NextResponse } from "next/server";
import { z } from "zod";
import { withRoute, withValidation, errorResponse } from "@/lib/api/with-validation";
import { EntryError, getEntryRecord, saveEntryRecord } from "@/lib/apps/entry-records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function entryResponse(e: unknown): NextResponse {
  if (e instanceof EntryError)
    return NextResponse.json({ error: e.message, errors: e.errors }, { status: e.status });
  return errorResponse(e);
}

async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const app = sp.get("app");
  const key = sp.get("key");
  if (!app || !key) return NextResponse.json({ error: "app,key required" }, { status: 400 });
  try {
    return NextResponse.json(await getEntryRecord(app, key));
  } catch (e) {
    return entryResponse(e);
  }
}
export const GET = withRoute(getRoute);

const body = z.object({
  app: z.string().min(1),
  key: z.string().min(1).optional(),
  values: z.record(z.string(), z.string()),
  baseRevision: z.string().optional(),
});

export const POST = withValidation(body, async ({ app, key, values, baseRevision }) => {
  try {
    const r = await saveEntryRecord({ appId: app, key, values, baseRevision });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return entryResponse(e);
  }
});
