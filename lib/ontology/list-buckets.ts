/**
 * 統計値のグラフに使う「区間」の切り方（純関数）。
 *
 * 数値の列は等幅の区間に分けて、区間ごとの件数を数える（ヒストグラム）。
 * **空の区間も 0 件として並べる** ―― 飛ばすと、分布の谷が見えず、棒が詰まって
 * 実際より偏りが小さく見える。
 */

export type BucketPlan = {
  /** 区間の幅 */
  step: number;
  /** 区間の数 */
  n: number;
  /** 全部が整数か（整数なら「10〜19」のように切る） */
  integer: boolean;
  /** 最小値（最初の区間の下端） */
  min: number;
};

const MAX_BUCKETS = 8;

/**
 * 区間の切り方を決める。整数だけの列は整数の幅で切る（0.3 歳のような区間を作らない）。
 * 最小と最大が同じなら区間は 1 つ。
 */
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

/** 区間 i の見出し。 */
export function bucketLabel(plan: BucketPlan, i: number): string {
  const lo = plan.min + i * plan.step;
  if (plan.integer) {
    const hi = lo + plan.step - 1;
    return hi === lo ? fmt(lo) : `${fmt(lo)}〜${fmt(hi)}`;
  }
  return plan.n === 1 ? fmt(lo) : `${fmt(lo)}〜${fmt(lo + plan.step)}`;
}

/**
 * 区間ごとの件数（`counts` は 区間の番号 → 件数。無い区間は 0 件）。
 * SQL 側の番号の振り方（`floor((値 - 最小) / 幅)`、最後の区間は最大値を含む）と対。
 */
export function bucketSeries(
  plan: BucketPlan,
  counts: ReadonlyMap<number, number>,
): { key: string; value: number }[] {
  return Array.from({ length: plan.n }, (_, i) => ({
    key: bucketLabel(plan, i),
    value: counts.get(i) ?? 0,
  }));
}
