import { describe, it, expect } from "vitest";
import { evaluateHealth, worst, type HealthInput } from "./evaluate";

const NOW = "2026-12-10T12:00:00.000Z";
const base: Omit<HealthInput, "rules"> = {
  now: NOW,
  lastBuild: { status: "succeeded", ms: 500 },
  updatedAt: "2026-12-10T11:00:00.000Z",
  outOfDate: null,
};
const one = (input: Partial<HealthInput>, rule: HealthInput["rules"][number]) =>
  evaluateHealth({ ...base, ...input, rules: [rule] })[0];

describe("直近のビルド", () => {
  it("成功なら ok", () => {
    expect(one({}, { kind: "lastBuild" })).toMatchObject({ level: "ok" });
  });
  it("失敗なら fail", () => {
    expect(one({ lastBuild: { status: "failed", ms: 10 } }, { kind: "lastBuild" })).toMatchObject({ level: "fail" });
  });
  it("一度もビルドしていないのは fail ではなく warn（まだ始まっていないだけ）", () => {
    expect(one({ lastBuild: null }, { kind: "lastBuild" })).toMatchObject({ level: "warn" });
  });
  it("中止は warn", () => {
    expect(one({ lastBuild: { status: "canceled", ms: 10 } }, { kind: "lastBuild" })).toMatchObject({ level: "warn" });
  });
});

describe("所要時間", () => {
  it("上限ちょうどは ok（境界を失敗にしない）", () => {
    expect(one({ lastBuild: { status: "succeeded", ms: 1000 } }, { kind: "buildDuration", maxMs: 1000 }))
      .toMatchObject({ level: "ok" });
  });
  it("超えたら fail で、実測と上限の両方を出す", () => {
    const f = one({ lastBuild: { status: "succeeded", ms: 3000 } }, { kind: "buildDuration", maxMs: 1000 });
    expect(f.level).toBe("fail");
    expect(f.message).toContain("3000ms");
    expect(f.message).toContain("1000ms");
  });
});

describe("鮮度", () => {
  it("上限内なら ok", () => {
    expect(one({}, { kind: "freshness", maxAgeHours: 24 })).toMatchObject({ level: "ok" });
  });
  it("超えたら fail", () => {
    expect(one({ updatedAt: "2026-12-01T12:00:00.000Z" }, { kind: "freshness", maxAgeHours: 24 }))
      .toMatchObject({ level: "fail" });
  });
  it("最終更新が分からないものを『古い』と言わない（warn に留める）", () => {
    expect(one({ updatedAt: null }, { kind: "freshness", maxAgeHours: 1 })).toMatchObject({ level: "warn" });
  });
  it("読めない時刻でも落ちない", () => {
    expect(one({ updatedAt: "きのう" }, { kind: "freshness", maxAgeHours: 1 })).toMatchObject({ level: "warn" });
  });
});

describe("上流への追従", () => {
  it("追いついていれば ok", () => {
    expect(one({}, { kind: "upToDate" })).toMatchObject({ level: "ok" });
  });
  it("直接の入力より古ければ fail", () => {
    expect(one({ outOfDate: "parent" }, { kind: "upToDate" })).toMatchObject({ level: "fail" });
  });
  it("先祖だけ新しいなら warn（直すのは上流が先）", () => {
    expect(one({ outOfDate: "ancestor" }, { kind: "upToDate" })).toMatchObject({ level: "warn" });
  });
});

describe("まとめ", () => {
  it("規則の順番どおりに返す", () => {
    const fs = evaluateHealth({
      ...base,
      rules: [{ kind: "upToDate" }, { kind: "lastBuild" }, { kind: "freshness", maxAgeHours: 24 }],
    });
    expect(fs.map((f) => f.kind)).toEqual(["upToDate", "lastBuild", "freshness"]);
  });
  it("1 つでも fail があれば全体は fail", () => {
    expect(worst([{ kind: "lastBuild", level: "ok", message: "" }, { kind: "upToDate", level: "fail", message: "" }]))
      .toBe("fail");
  });
  it("fail が無く warn があれば warn", () => {
    expect(worst([{ kind: "lastBuild", level: "ok", message: "" }, { kind: "upToDate", level: "warn", message: "" }]))
      .toBe("warn");
  });
  it("規則が無ければ ok", () => {
    expect(worst([])).toBe("ok");
  });
});
