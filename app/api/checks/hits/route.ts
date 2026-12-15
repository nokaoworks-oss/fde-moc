import { NextResponse } from "next/server";
import { visibleCheckHits } from "@/lib/accounts/context";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json({ hits: await visibleCheckHits() });
}

export const GET = withRoute(getRoute);
