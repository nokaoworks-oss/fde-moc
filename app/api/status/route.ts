import { NextResponse } from "next/server";
import { runChecks } from "@/lib/ci/checks";
import { currentBranch } from "@/lib/branches/context";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  const branch = await currentBranch();
  const { results, ok } = await runChecks();
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  return NextResponse.json({ branch, ok, passed, failed });
}

export const GET = withRoute(getRoute);
