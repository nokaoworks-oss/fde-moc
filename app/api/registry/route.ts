import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { withRoute } from "@/lib/api/with-validation";
import { redactRegistry } from "@/lib/connections/redact";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json(redactRegistry(await loadRegistry()));
}

export const GET = withRoute(getRoute);
