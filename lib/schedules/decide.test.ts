import { describe, it, expect } from "vitest";
import { decideRun } from "./decide";

const base = { paused: false, inProgress: false, stale: ["ds_a"] };

describe("decideRun", () => {
  it("古いものがあればビルドする", () => {
    const d = decideRun(base);
    expect(d.build).toBe(true);
    expect(d.outcome).toBeNull();
  });

  it("すべて最新なら『無視』（失敗ではない）", () => {
    const d = decideRun({ ...base, stale: [] });
    expect(d.build).toBe(false);
    expect(d.outcome).toBe("skipped");
    expect(d.reason).toContain("最新");
  });

  it("一時停止中は何も起こさない", () => {
    expect(decideRun({ ...base, paused: true })).toMatchObject({ build: false, outcome: "skipped" });
  });

  it("一時停止は、古いものがあっても優先される", () => {
    const d = decideRun({ paused: true, inProgress: false, stale: ["a", "b", "c"] });
    expect(d.build).toBe(false);
    expect(d.reason).toBe("一時停止中");
  });

  it("前回が動いているあいだは重ねない", () => {
    const d = decideRun({ ...base, inProgress: true });
    expect(d.build).toBe(false);
    expect(d.reason).toContain("まだ動いて");
  });

  it("理由には件数を出す（なぜ動いたかが後から読める）", () => {
    expect(decideRun({ ...base, stale: ["a", "b"] }).reason).toContain("2 件");
  });
});
