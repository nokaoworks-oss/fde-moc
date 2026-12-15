import { NextResponse } from "next/server";
import { runChecks } from "@/lib/ci/checks";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json(await runChecks());
}

export const GET = withRoute(getRoute);
