import { NextResponse } from "next/server";
import { buildLineage } from "@/lib/lineage/graph";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json(await buildLineage());
}

export const GET = withRoute(getRoute);
