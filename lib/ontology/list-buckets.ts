export type BucketPlan = {
  step: number;
  n: number;
  integer: boolean;
  min: number;
};

const MAX_BUCKETS = 8;

export function planBuckets(min: number, max: number, allInteger: boolean): BucketPlan {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min)
    return { step: 1, n: 1, integer: allInteger, min: Number.isFinite(min) ? min : 0 };
  if (allInteger) {
    const span = max - min + 1;
    const step = Math.max(1, Math.ceil(span / MAX_BUCKETS));
    return { step, n: Math.ceil(span / step), integer: true, min };
  }
  if (max === min) return { step: 1, n: 1, integer: false, min };
  return { step: (max - min) / MAX_BUCKETS, n: MAX_BUCKETS, integer: false, min };
}

const fmt = (v: number) => v.toLocaleString("ja-JP", { maximumFractionDigits: 2 });

export function bucketLabel(plan: BucketPlan, i: number): string {
  const lo = plan.min + i * plan.step;
  if (plan.integer) {
    const hi = lo + plan.step - 1;
    return hi === lo ? fmt(lo) : `${fmt(lo)}〜${fmt(hi)}`;
  }
  return plan.n === 1 ? fmt(lo) : `${fmt(lo)}〜${fmt(lo + plan.step)}`;
}

export function bucketSeries(
  plan: BucketPlan,
  counts: ReadonlyMap<number, number>,
): { key: string; value: number }[] {
  return Array.from({ length: plan.n }, (_, i) => ({
    key: bucketLabel(plan, i),
    value: counts.get(i) ?? 0,
  }));
}
