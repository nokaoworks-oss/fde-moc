/**
 * 健全性チェック（Foundry の Health checks）。純関数・副作用なし。
 *
 * 既存の「検証（CI/CD）」（`defs/checks`）が **中身** を見るのに対し、こちらは
 * **パイプラインの状態** を見る ―― 最後のビルドは成功したか、時間がかかりすぎていないか、
 * データが古くなっていないか。
 *
 * **見つけても自動では直さない。** 挙げるだけで、作り直すかどうかは人が決める。
 * システムが勝手に辻褄を合わせにいくと、その結果を誰も検証しなくなる。
 */

export type HealthRule =
  /** 直近のビルドが成功しているか。 */
  | { kind: "lastBuild" }
  /** ビルドが決めた時間内に終わっているか。 */
  | { kind: "buildDuration"; maxMs: number }
  /** 最後に中身が変わってからの経過時間。 */
  | { kind: "freshness"; maxAgeHours: number }
  /** 上流より古くなっていないか。 */
  | { kind: "upToDate" };

export type HealthLevel = "ok" | "warn" | "fail";

export type HealthFinding = {
  kind: HealthRule["kind"];
  level: HealthLevel;
  message: string;
};

export type HealthInput = {
  /** 判定時刻（ISO）。外から渡す＝テストで時刻を固定できる。 */
  now: string;
  /** 直近のビルド。一度も無ければ null。 */
  lastBuild: { status: string; ms: number } | null;
  /** 中身が最後に変わった時刻（ISO）。分からなければ null。 */
  updatedAt: string | null;
  /** 上流より古いか（`lib/lineage/freshness` の判定をそのまま渡す）。 */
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
    // 一度もビルドしていないのは「失敗」ではない。まだ始まっていないだけ。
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
    // 更新時刻が分からないものを「古い」と言わない。
    // 分からないものを赤くすると、色が信用されなくなる。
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

/** まとめた重さ。1 つでも fail があれば fail、無ければ warn、どちらも無ければ ok。 */
export function worst(findings: HealthFinding[]): HealthLevel {
  if (findings.some((f) => f.level === "fail")) return "fail";
  if (findings.some((f) => f.level === "warn")) return "warn";
  return "ok";
}
