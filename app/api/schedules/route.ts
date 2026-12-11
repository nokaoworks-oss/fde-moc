import { NextResponse } from "next/server";
import { z } from "zod";
import { scheduleDef } from "@/lib/ontology/schema";
import { readDefs, writeScheduleDef } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { listRuns } from "@/lib/schedules/store";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 保存済みスケジュールと、直近の実行履歴。 */
export async function GET() {
  const defs = (await readDefs("schedules"))
    .map((d) => scheduleDef.safeParse(d))
    .flatMap((r) => (r.success ? [r.data] : []));
  const datasets = await listDatasets();
  const runs = await listRuns(undefined, 100);
  return NextResponse.json({
    schedules: defs.map((d) => ({
      def: d,
      targetName: datasets.find((x) => x.id === d.target)?.name ?? d.target,
      runs: runs.filter((r) => r.scheduleId === d.id).slice(0, 10),
    })),
  });
}

export const POST = withValidation(z.object({ schedule: scheduleDef }), async ({ schedule }) => {
  const datasets = await listDatasets();
  const target = datasets.find((d) => d.id === schedule.target);
  if (!target) {
    return NextResponse.json({ error: "対象のデータセットが見つかりません" }, { status: 400 });
  }
  // ビューは行を持たないので作り直す意味が無い。読むたびに合成される。
  if (target.viewId) {
    return NextResponse.json(
      { error: "ビューは作り直せません（読むたびに元から合成されます）" },
      { status: 400 },
    );
  }
  await writeScheduleDef(schedule);
  return NextResponse.json({ ok: true });
});
