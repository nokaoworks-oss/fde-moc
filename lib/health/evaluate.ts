export type HealthRule =
  | { kind: "lastBuild" }
  | { kind: "buildDuration"; maxMs: number }
  | { kind: "freshness"; maxAgeHours: number }
  | { kind: "upToDate" };

export type HealthLevel = "ok" | "warn" | "fail";

export type HealthFinding = {
  kind: HealthRule["kind"];
  level: HealthLevel;
  message: string;
};

export type HealthInput = {
  now: string;
  lastBuild: { status: string; ms: number } | null;
  updatedAt: string | null;
  outOfDate: "parent" | "ancestor" | null;
  rules: HealthRule[];
};

const hours = (ms: number) => Math.floor(ms / 3600000);

export function evaluateHealth(input: HealthInput): HealthFinding[] {
  return input.rules.map((rule) => judge(rule, input));
}

function judge(rule: HealthRule, input: HealthInput): HealthFinding {
  const { lastBuild, updatedAt, outOfDate, now } = input;

  if (rule.kind === "lastBuild") {
    if (!lastBuild) return { kind: rule.kind, level: "warn", message: "まだ一度もビルドしていません" };
    if (lastBuild.status === "succeeded") return { kind: rule.kind, level: "ok", message: "直近のビルドは成功" };
    if (lastBuild.status === "running") return { kind: rule.kind, level: "ok", message: "ビルド実行中" };
    if (lastBuild.status === "canceled") return { kind: rule.kind, level: "warn", message: "直近のビルドは中止された" };
    return { kind: rule.kind, level: "fail", message: "直近のビルドが失敗している" };
  }

  if (rule.kind === "buildDuration") {
    if (!lastBuild) return { kind: rule.kind, level: "warn", message: "まだ一度もビルドしていません" };
    if (lastBuild.ms <= rule.maxMs) {
      return { kind: rule.kind, level: "ok", message: `${lastBuild.ms}ms（上限 ${rule.maxMs}ms）` };
    }
    return {
      kind: rule.kind,
      level: "fail",
      message: `${lastBuild.ms}ms かかっている（上限 ${rule.maxMs}ms）`,
    };
  }

  if (rule.kind === "freshness") {
    if (!updatedAt) return { kind: rule.kind, level: "warn", message: "最終更新が分かりません" };
    const age = Date.parse(now) - Date.parse(updatedAt);
    if (Number.isNaN(age)) return { kind: rule.kind, level: "warn", message: "最終更新が読めません" };
    if (age <= rule.maxAgeHours * 3600000) {
      return { kind: rule.kind, level: "ok", message: `${hours(age)} 時間前に更新（上限 ${rule.maxAgeHours} 時間）` };
    }
    return {
      kind: rule.kind,
      level: "fail",
      message: `${hours(age)} 時間更新されていない（上限 ${rule.maxAgeHours} 時間）`,
    };
  }

  if (outOfDate === "parent") {
    return { kind: rule.kind, level: "fail", message: "直接の入力より古い（作り直しが要る）" };
  }
  if (outOfDate === "ancestor") {
    return { kind: rule.kind, level: "warn", message: "もっと上流だけが新しい" };
  }
  return { kind: rule.kind, level: "ok", message: "上流に追いついている" };
}

export function worst(findings: HealthFinding[]): HealthLevel {
  if (findings.some((f) => f.level === "fail")) return "fail";
  if (findings.some((f) => f.level === "warn")) return "warn";
  return "ok";
}
