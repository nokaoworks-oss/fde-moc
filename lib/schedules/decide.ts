export type ScheduleOutcome = "succeeded" | "skipped" | "failed";

export type Decision = {
  build: boolean;
  outcome: Extract<ScheduleOutcome, "skipped"> | null;
  reason: string;
};

export function decideRun(input: {
  paused: boolean;
  inProgress: boolean;
  stale: string[];
}): Decision {
  if (input.paused) return { build: false, outcome: "skipped", reason: "一時停止中" };

  if (input.inProgress) {
    return { build: false, outcome: "skipped", reason: "前回の実行がまだ動いています" };
  }

  if (input.stale.length === 0) {
    return { build: false, outcome: "skipped", reason: "すべて最新です（作り直す対象がありません）" };
  }

  return { build: true, outcome: null, reason: `${input.stale.length} 件が上流より古い` };
}
