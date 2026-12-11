import { NextResponse } from "next/server";
import { withRoute } from "@/lib/api/with-validation";
import { scheduleDef } from "@/lib/ontology/schema";
import { readDefs } from "@/lib/defs/loader";
import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { datasetDeps } from "@/lib/lineage/deps";
import { outOfDate } from "@/lib/lineage/freshness";
import { decideRun } from "@/lib/schedules/decide";
import { recordRun, listRuns } from "@/lib/schedules/store";
import { submitBuild } from "@/lib/builds/queue";
import { listBuilds } from "@/lib/builds/store";
import { currentBranch } from "@/lib/branches/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * スケジュールを 1 回実行する。
 *
 * **古いものが無ければビルドを起こさず「無視」で記録する。** 毎回作り直すと、
 * 変わっていないのに更新時刻だけが進み、下流が全部「古い」になって連鎖する。
 */
async function postRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const defs = (await readDefs("schedules"))
    .map((d) => scheduleDef.safeParse(d))
    .flatMap((r) => (r.success ? [r.data] : []));
  const def = defs.find((d) => d.id === id);
  if (!def) return NextResponse.json({ error: "スケジュールが見つかりません" }, { status: 404 });

  const [reg, datasets, builds] = await Promise.all([
    loadRegistry(),
    listDatasets(),
    listBuilds(20),
  ]);
  const updatedAt = new Map(datasets.map((d) => [d.id, d.updatedAt]));
  const depsOf = datasetDeps(reg.pipelines);
  // 対象そのものが上流より古いかだけを見る（下流は対象のビルドが連鎖させる）
  const stale = outOfDate(def.target, updatedAt, depsOf) ? [def.target] : [];
  const inProgress = builds.some((b) => b.status === "running" && b.target === def.target);

  const decision = decideRun({ paused: def.paused, inProgress, stale });
  const at = new Date().toISOString();

  if (!decision.build) {
    const run = await recordRun({ scheduleId: id, at, outcome: "skipped", reason: decision.reason });
    return NextResponse.json({ ok: true, run });
  }

  try {
    const build = await submitBuild({
      target: def.target,
      executor: `スケジュール: ${def.label}`,
      branch: await currentBranch(),
    });
    const run = await recordRun({
      scheduleId: id,
      at,
      // 「成功」はビルドを**起こせた**という意味。ビルド自体の成否は build を見る。
      outcome: build.status === "failed" ? "failed" : "succeeded",
      buildId: build.id,
      reason: decision.reason,
    });
    return NextResponse.json({ ok: true, run, build: { id: build.id, status: build.status } });
  } catch (e) {
    const run = await recordRun({
      scheduleId: id,
      at,
      outcome: "failed",
      reason: (e as Error).message,
    });
    return NextResponse.json({ ok: false, run }, { status: 500 });
  }
}

/** このスケジュールの実行履歴。 */
async function getRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return NextResponse.json({ runs: await listRuns(id, 50) });
}

export const POST = withRoute(postRoute);

export const GET = withRoute(getRoute);
