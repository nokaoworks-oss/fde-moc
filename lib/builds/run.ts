import { getDatasetMeta } from "@/lib/datasets/store";
import { generateId } from "@/lib/utils";
import { recomputeDataset } from "@/lib/datasets/transform";
import { saveBuild, type Build, type BuildStage, type BuildDataset } from "@/lib/builds/store";

/**
 * ビルドを実行する（＝対象データセットのパイプライン再計算）。
 * ステージ（開始/定義読込/実行/完了）とデータセット別の所要・結果・ログを記録する。
 * 同期実行なので完了状態で保存される（Foundry の Spark 長時間ジョブは非同期だが、
 * ここでは DuckDB 上の再計算を計測して記録する）。
 */
export async function runBuild(input: {
  target: string;
  executor: string;
  branch: string;
}): Promise<Build> {
  const t0 = Date.now();
  const id = generateId("b_", 8);
  const meta = await getDatasetMeta(input.target);
  const stages: BuildStage[] = [];
  const datasets: BuildDataset[] = [];
  const log: string[] = [];
  const start = (name: string): BuildStage => {
    const s: BuildStage = { name, startedAt: new Date().toISOString() };
    stages.push(s);
    return s;
  };
  const end = (s: BuildStage) => {
    s.finishedAt = new Date().toISOString();
  };

  log.push(`ビルド開始: ${meta?.name ?? input.target}（ブランチ ${input.branch}）`);
  const s1 = start("開始");
  end(s1);
  const s2 = start("定義の読込");
  end(s2);

  const s3 = start("実行");
  let status: Build["status"] = "succeeded";
  let error: string | undefined;
  try {
    if (!meta) throw new Error(`対象データセット(${input.target})が見つかりません`);
    const results = await recomputeDataset(input.target, (step) => {
      datasets.push({
        id: step.id,
        name: step.name,
        status: "succeeded",
        ms: step.ms,
        rowCount: step.rowCount,
        startedAt: step.startedAt,
      });
      log.push(`  再構築 ${step.name}: ${step.rowCount}行 (${step.ms}ms)`);
    });
    log.push(
      results.length
        ? `ビルド成功: ${results.length}件のデータセット/オントロジーを再構築`
        : "ビルド成功: 依存する派生はありません（対象は取込元のみ）",
    );
  } catch (e) {
    status = "failed";
    error = e instanceof Error ? e.message : String(e);
    log.push(`エラー: ${error}`);
  }
  end(s3);
  const s4 = start("完了");
  end(s4);

  const build: Build = {
    id,
    target: input.target,
    targetName: meta?.name ?? input.target,
    branch: input.branch,
    executor: input.executor,
    status,
    startedAt: new Date(t0).toISOString(),
    finishedAt: new Date().toISOString(),
    ms: Date.now() - t0,
    stages,
    datasets,
    log,
    error,
  };
  await saveBuild(build);
  return build;
}
