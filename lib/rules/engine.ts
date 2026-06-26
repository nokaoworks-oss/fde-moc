import type { RuleDef } from "@/lib/ontology/schema";
import { evaluateRule } from "@/lib/rules/evaluate";
import {
  getObjects,
  getObject,
  getLinksFrom,
  upsertObject,
} from "@/lib/ontology/store";

/**
 * 汎用ルールエンジン（server専用）。RuleDef を解釈して派生属性を再計算する。
 * 特定の業務型・属性名・金額は一切ハードコードせず、すべて defs から受け取る。
 * これにより「連鎖の仕組み（汎用）」と「連鎖の中身（個別業務）」が分離される。
 */

/** target から via のリンクを順に辿り、到達オブジェクトの type/id を返す */
async function resolveVia(
  type: string,
  id: string,
  via: string[],
): Promise<{ type: string; id: string } | null> {
  let cur = { type, id };
  for (const linkName of via) {
    const link = (await getLinksFrom(cur.type, cur.id)).find(
      (l) => l.name === linkName,
    );
    if (!link) return null;
    cur = { type: link.to_type, id: link.to_id };
  }
  return cur;
}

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
