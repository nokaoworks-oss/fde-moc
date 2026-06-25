/**
 * 被災者生活再建支援金の算定（F5, 純関数）。
 * 値は実制度に寄せた近似（デモ用）: 基礎支援金(全壊100/大規模半壊50万) +
 * 加算支援金(建設200万を想定) を合算。中規模半壊は加算相当の限定支援に簡略化。
 *
 * 純関数なので単体テストしやすく、被害程度が変わっても呼び直すだけで連鎖が反映される。
 */

export type PaymentCategory = "基礎+加算" | "加算" | "対象外";

export type PaymentResult = {
  category: PaymentCategory;
  amount: number; // 円
};

const TABLE: Record<string, PaymentResult> = {
  全壊: { category: "基礎+加算", amount: 3_000_000 },
  大規模半壊: { category: "基礎+加算", amount: 2_500_000 },
  中規模半壊: { category: "加算", amount: 1_000_000 },
  半壊: { category: "対象外", amount: 0 },
  準半壊: { category: "対象外", amount: 0 },
  一部損壊: { category: "対象外", amount: 0 },
};

export function computePayment(damageLevel: string | undefined): PaymentResult {
  if (!damageLevel) return { category: "対象外", amount: 0 };
  return TABLE[damageLevel] ?? { category: "対象外", amount: 0 };
}
