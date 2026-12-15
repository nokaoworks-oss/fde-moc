import { applyDiff, loadRegistry } from "@/lib/defs/loader";
import { applyRules } from "@/lib/rules/engine";
import type { OntologyDiff } from "@/lib/ai/types";

export async function applyOntologyDiff(
  diff: OntologyDiff,
): Promise<{ objectType: string; added: string[] }[]> {
  const applied = await applyDiff(diff);
  const reg = await loadRegistry();
  await applyRules(reg.rules);
  return applied;
}
