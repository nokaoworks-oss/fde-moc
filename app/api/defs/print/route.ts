import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { loadRegistry, setPrintSettings } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 帳票の共通見出し（発行元・注記）。 */
async function getRoute() {
  return NextResponse.json({ settings: (await loadRegistry()).printSettings });
}

export const POST = withValidation(
  z.object({ organization: z.string().max(100), note: z.string().max(200).optional() }),
  async (data) => {
    await setPrintSettings(data);
    return NextResponse.json({ ok: true });
  },
);

export const GET = withRoute(getRoute);
