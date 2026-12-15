import type { RuleDef } from "@/lib/ontology/schema";
import { evaluateRule } from "@/lib/rules/evaluate";
import { getObjects, upsertObjects } from "@/lib/ontology/store";
import { resolveViaMany } from "@/lib/ontology/traverse";

export async function applyRule(rule: RuleDef): Promise<number> {
  const targets = await getObjects(rule.target);
  if (targets.length === 0) return 0;

  const resolved = await resolveViaMany(rule.target, targets.map((o) => o.id), rule.via);
  const attrsOf = new Map<string, Map<string, Record<string, unknown>>>();
  for (const t of new Set([...resolved.values()].map((v) => v.type)))
    attrsOf.set(t, new Map((await getObjects(t)).map((o) => [o.id, o.attrs])));

  const changed: { id: string; attrs: Record<string, unknown> }[] = [];
  for (const obj of targets) {
    const to = resolved.get(obj.id);
    const related = to ? attrsOf.get(to.type)?.get(to.id) : undefined;
    let value: string | undefined;
    if (to) {
      for (const attr of rule.sourceAttributes) {
        const v = related?.[attr];
        if (v !== undefined && v !== null && v !== "") {
          value = String(v);
          break;
        }
      }
    }
    const result = evaluateRule(rule, value);
    let dirty = false;
    for (const [k, val] of Object.entries(result)) {
      if (obj.attrs[k] !== val) {
        obj.attrs[k] = val;
        dirty = true;
      }
    }
    if (dirty) changed.push({ id: obj.id, attrs: obj.attrs });
  }
  await upsertObjects(rule.target, changed);
  return changed.length;
}

export async function applyRules(rules: RuleDef[]): Promise<number> {
  let total = 0;
  for (const rule of rules) total += await applyRule(rule);
  return total;
}
