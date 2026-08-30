/**
 * 属性の突き合わせ（純関数）。
 *
 * 業務アプリの絞り込みと、データの妥当性検証の両方がこれを使う。
 * 同じ「gt / lte / contains」が場所によって違う意味になると、
 * 画面で見えている件数と検証の件数が食い違って誰も信用できなくなる。
 */

export type CompareOp =
  | "eq"
  | "ne"
  | "contains"
  | "gt"
  | "lt"
  | "gte"
  | "lte"
  | "empty"
  | "notEmpty";

/**
 * 大小比較。両方が数値として読めるなら数値で、そうでなければ文字列で比べる。
 * 日付（2026-08-31）は文字列比較で前後関係が正しく出るので、期間の判定に使える。
 */
export function cmp(a: unknown, b: unknown): number {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  const na = Number(sa.replace(/,/g, ""));
  const nb = Number(sb.replace(/,/g, ""));
  if (sa !== "" && sb !== "" && Number.isFinite(na) && Number.isFinite(nb))
    return na === nb ? 0 : na < nb ? -1 : 1;
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

/** 1 つの条件を判定する。 */
export function compare(op: CompareOp, raw: unknown, value: unknown): boolean {
  const s = String(raw ?? "");
  switch (op) {
    case "ne":
      return s !== String(value ?? "");
    case "contains":
      return s.includes(String(value ?? ""));
    case "gt":
      return cmp(raw, value) > 0;
    case "lt":
      return cmp(raw, value) < 0;
    case "gte":
      return cmp(raw, value) >= 0;
    case "lte":
      return cmp(raw, value) <= 0;
    case "empty":
      return s.trim() === "";
    case "notEmpty":
      return s.trim() !== "";
    default:
      return s === String(value ?? "");
  }
}

/** 条件 1 つ分の宣言。値は定数でも、別の属性でもよい（納期 < 受注日 のような整合性）。 */
export type Condition = {
  attribute: string;
  op?: CompareOp;
  value?: string;
  valueAttribute?: string;
};

/** すべての条件に当てはまるか（AND）。条件が空なら真。 */
export function matchesAll(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
): boolean {
  return conditions.every((c) =>
    compare(
      c.op ?? "eq",
      attrs[c.attribute],
      c.valueAttribute ? attrs[c.valueAttribute] : (c.value ?? ""),
    ),
  );
}
