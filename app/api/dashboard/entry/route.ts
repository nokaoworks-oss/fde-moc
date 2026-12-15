import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation } from "@/lib/api/with-validation";
import { applySetup, previewSetup, setupInput, SetupError } from "@/lib/apps/entry-setup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ action: z.enum(["plan", "apply"]), setup: setupInput });

export const POST = withValidation(body, async ({ action, setup }) => {
  try {
    if (action === "plan") return NextResponse.json(await previewSetup(setup));
    return NextResponse.json({ ok: true, ...(await applySetup(setup)) });
  } catch (e) {
    if (e instanceof SetupError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
});
