import { NextResponse } from "next/server";
import { z } from "zod";
import { healthCheckDef } from "@/lib/ontology/schema";
import { readDefs, writeHealthCheckDef, loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { listBuilds } from "@/lib/builds/store";
import { datasetDeps } from "@/lib/lineage/deps";
import { outOfDate } from "@/lib/lineage/freshness";
import { evaluateHealth, worst } from "@/lib/health/evaluate";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 宣言された健全性チェックを、いまの状態で評価して返す。
 *
 * **直さない。** 結果を返すだけで、作り直しは起こさない。
 */
export async function GET() {
  const defs = (await readDefs("health"))
    .map((d) => healthCheckDef.safeParse(d))
    .flatMap((r) => (r.success ? [r.data] : []));

  const [reg, datasets, builds] = await Promise.all([loadRegistry(), listDatasets(), listBuilds(200)]);
  const updatedAt = new Map(datasets.map((d) => [d.id, d.updatedAt]));
  const depsOf = datasetDeps(reg.pipelines);
  const now = new Date().toISOString();

  const checks = defs.map((def) => {
    const ds = datasets.find((d) => d.id === def.target);
    // 同じ対象のビルドのうち、いちばん新しいもの
    const last = builds.filter((b) => b.target === def.target)[0] ?? null;
    const findings = evaluateHealth({
      now,
      lastBuild: last ? { status: last.status, ms: last.ms } : null,
      updatedAt: ds?.updatedAt ?? null,
      outOfDate: outOfDate(def.target, updatedAt, depsOf),
      rules: def.rules,
    });
    return {
      def,
      targetName: ds?.name ?? def.target,
      missing: !ds,
      level: worst(findings),
      findings,
    };
  });

  return NextResponse.json({ checks });
}

export const POST = withValidation(z.object({ check: healthCheckDef }), async ({ check }) => {
  const datasets = await listDatasets();
  if (!datasets.some((d) => d.id === check.target)) {
    return NextResponse.json({ error: "対象のデータセットが見つかりません" }, { status: 400 });
  }
  await writeHealthCheckDef(check);
  return NextResponse.json({ ok: true });
});
