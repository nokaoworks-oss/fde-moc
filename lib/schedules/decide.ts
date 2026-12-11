/**
 * スケジュールを実行したとき、ビルドを起こすかどうかを決める（純関数）。
 *
 * 結果は 3 つ。**「無視」は失敗ではない** ―― すべて最新で、やる仕事が
 * 無かったということ。ここを失敗にすると、何もしていないのに赤が並び、
 * 本当の失敗が埋もれる。
 */
export type ScheduleOutcome = "succeeded" | "skipped" | "failed";

export type Decision = {
  build: boolean;
  outcome: Extract<ScheduleOutcome, "skipped"> | null;
  reason: string;
};

export function decideRun(input: {
  /** 一時停止中か。止めている間に起きたことは引き継がない。 */
  paused: boolean;
  /** 前回の実行がまだ動いているか。 */
  inProgress: boolean;
  /** 作り直す必要がある対象（上流より古いもの）。空ならやる仕事が無い。 */
  stale: string[];
}): Decision {
  // 止めている間はトリガーを拾わない。溜めて後でまとめて流すと、
  // 再開した瞬間に意図しない量のビルドが走る。
  if (input.paused) return { build: false, outcome: "skipped", reason: "一時停止中" };

  // 前回が動いている間は重ねない。同じ出力を 2 本が同時に作り直すと、
  // どちらの結果が残ったか分からなくなる。
  if (input.inProgress) {
    return { build: false, outcome: "skipped", reason: "前回の実行がまだ動いています" };
  }

  if (input.stale.length === 0) {
    return { build: false, outcome: "skipped", reason: "すべて最新です（作り直す対象がありません）" };
  }

  return { build: true, outcome: null, reason: `${input.stale.length} 件が上流より古い` };
}
