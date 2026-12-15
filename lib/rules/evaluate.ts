import type { RuleDef } from "@/lib/ontology/schema";

export function evaluateRule(
  rule: RuleDef,
  sourceValue: string | undefined,
): Record<string, string | number> {
  if (sourceValue && rule.map[sourceValue]) return rule.map[sourceValue];
  return rule.default;
}
