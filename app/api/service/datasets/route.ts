import { NextResponse } from "next/server";
import { listDatasets } from "@/lib/datasets/store";
import { withServiceRoute } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET → 書き込める入れ物の一覧（名前と列）。
 *
 * 外のサービスが「宣言した列が本当にあるか」を確かめるために要る。
 * 行の中身は返さない ―― 業務データを外へ出す口にしない。
 */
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
