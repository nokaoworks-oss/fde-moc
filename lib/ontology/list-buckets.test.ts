import { describe, expect, it } from "vitest";
import { bucketLabel, bucketSeries, planBuckets } from "./list-buckets";

describe("planBuckets", () => {
  it("整数だけの列は整数の幅で切る（0.3 歳のような区間を作らない）", () => {
    const plan = planBuckets(3, 92, true);
    expect(plan).toEqual({ step: 12, n: 8, integer: true, min: 3 });
    expect(bucketLabel(plan, 0)).toBe("3〜14");
    expect(bucketLabel(plan, 7)).toBe("87〜98");
  });

  it("小数を含む列は等分する", () => {
    const plan = planBuckets(0, 1, false);
    expect(plan.n).toBe(8);
    expect(plan.step).toBeCloseTo(0.125);
  });

  it("最小と最大が同じなら区間は 1 つ", () => {
    expect(planBuckets(5, 5, true).n).toBe(1);
    expect(planBuckets(5, 5, false).n).toBe(1);
    expect(bucketLabel(planBuckets(5, 5, true), 0)).toBe("5");
  });

  it("範囲が狭いときは区間を増やさない（幅 1 の区間が範囲を覆う）", () => {
    const plan = planBuckets(1, 3, true);
    expect(plan.step).toBe(1);
    expect(plan.n).toBe(3);
  });

  it("有限でない値でも落ちない", () => {
    expect(planBuckets(Number.NaN, 1, true).n).toBe(1);
  });
});

describe("bucketSeries", () => {
  it("件数の無い区間も 0 件として並べる（谷が見えなくなるのを防ぐ）", () => {
    const plan = planBuckets(0, 29, true);
    const s = bucketSeries(plan, new Map([[0, 4], [3, 2]]));
    expect(s).toHaveLength(plan.n);
    expect(s[0].value).toBe(4);
    expect(s[1].value).toBe(0);
    expect(s[3].value).toBe(2);
  });
});
