import type { RuleDef } from "@/lib/ontology/schema";
import { evaluateRule } from "@/lib/rules/evaluate";
import { getObjects, getObject, upsertObject } from "@/lib/ontology/store";
import { resolveVia } from "@/lib/ontology/traverse";

/**
 * 汎用ルールエンジン（server専用）。RuleDef を解釈して派生属性を再計算する。
 * 特定の業務型・属性名・金額は一切ハードコードせず、すべて defs から受け取る。
 * これにより「連鎖の仕組み（汎用）」と「連鎖の中身（個別業務）」が分離される。
 */

export async function applyRule(rule: RuleDef): Promise<number> {
  const targets = await getObjects(rule.target);
  let updated = 0;
  for (const obj of targets) {
    const resolved = await resolveVia(rule.target, obj.id, rule.via);
    let value: string | undefined;
    if (resolved) {
      const ro = await getObject(resolved.type, resolved.id);
      for (const attr of rule.sourceAttributes) {
        const v = ro?.attrs[attr];
        if (v !== undefined && v !== null && v !== "") {
          value = String(v);
          break;
        }
      }
    }
    const result = evaluateRule(rule, value);
    let changed = false;
    for (const [k, val] of Object.entries(result)) {
      if (obj.attrs[k] !== val) {
        obj.attrs[k] = val;
        changed = true;
      }
    }
    if (changed) {
      await upsertObject(rule.target, obj.id, obj.attrs);
      updated++;
    }
  }
  return updated;
}

export async function applyRules(rules: RuleDef[]): Promise<number> {
  let total = 0;
  for (const rule of rules) total += await applyRule(rule);
  return total;
}
