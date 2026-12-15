import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { listApps } from "@/lib/dashboard/compute";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json({ apps: listApps(await loadRegistry()) });
}

export const GET = withRoute(getRoute);
