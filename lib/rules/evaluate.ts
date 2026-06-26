import type { RuleDef } from "@/lib/ontology/schema";

/**
 * ルールの純粋評価: 源泉値 → 設定すべき {属性:値}。
 * ストアに依存しないので単体テスト・サンプル生成からも再利用できる。
 * 業務固有の対応表はすべて RuleDef（defs）側にあり、ここに直書きは無い。
 */
export function evaluateRule(
  rule: RuleDef,
  sourceValue: string | undefined,
): Record<string, string | number> {
  if (sourceValue && rule.map[sourceValue]) return rule.map[sourceValue];
  return rule.default;
}
