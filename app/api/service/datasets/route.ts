import { NextResponse } from "next/server";
import { listDatasets } from "@/lib/datasets/store";
import { withServiceRoute } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  const datasets = (await listDatasets()).map((d) => ({
    id: d.id,
    name: d.name,
    columns: d.columns.map((c) => c.name),
    rowCount: d.rowCount,
    derived: d.pipelineId !== undefined,
  }));
  return NextResponse.json({ datasets });
}

export const GET = withServiceRoute(getRoute);
