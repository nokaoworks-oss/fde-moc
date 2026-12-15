import type {
  TriggerDef,
  TriggerEffect,
  OntologyRegistry,
} from "@/lib/ontology/schema";
import { applyAction } from "@/lib/actions/engine";
import { runFlow } from "@/lib/flows/engine";
import { applyRules } from "@/lib/rules/engine";
import { getObjects } from "@/lib/ontology/store";

type Attrs = Record<string, unknown>;

function filterHolds(when: TriggerDef["when"], attrs: Attrs): boolean {
  return when.every((f) => String(attrs[f.attribute] ?? "") === String(f.equals));
}

async function applyEffect(
  reg: OntologyRegistry,
  effect: TriggerEffect,
  type: string,
  id: string,
): Promise<string | null> {
  if (effect.kind === "action") {
    const r = await applyAction(reg.actions, effect.action, type, id);
    if (!r.ok) return null;
    return reg.actions.find((a) => a.id === effect.action)?.label ?? effect.action;
  }
  const r = await runFlow(reg.flows, reg.actions, reg.rules, effect.flow, type, id);
  if (!r.ok) return null;
  return reg.flows.find((f) => f.id === effect.flow)?.label ?? effect.flow;
}

export type TriggerFireResult = { trigger: string; target: string; ran: string };

export async function fireInstanceTriggers(
  reg: OntologyRegistry,
  event: "object.created" | "object.changed",
  type: string,
  id: string,
  next: Attrs,
  prev: Attrs | null,
): Promise<TriggerFireResult[]> {
  const fired: TriggerFireResult[] = [];
  for (const t of reg.triggers) {
    if (t.on.on !== event || t.on.object !== type) continue;
    if (!filterHolds(t.when, next)) continue;
    if (event === "object.changed" && prev && filterHolds(t.when, prev)) continue;
    const ran = await applyEffect(reg, t.effect, type, id);
    if (ran) fired.push({ trigger: t.label, target: id, ran });
  }
  if (fired.length) await applyRules(reg.rules);
  return fired;
}

async function fireScan(
  reg: OntologyRegistry,
  triggers: TriggerDef[],
): Promise<TriggerFireResult[]> {
  const fired: TriggerFireResult[] = [];
  for (const t of triggers) {
    const rows = await getObjects(t.on.object);
    for (const row of rows) {
      if (!filterHolds(t.when, row.attrs)) continue;
      const ran = await applyEffect(reg, t.effect, t.on.object, row.id);
      if (ran) fired.push({ trigger: t.label, target: row.id, ran });
    }
  }
  if (fired.length) await applyRules(reg.rules);
  return fired;
}

export async function fireTriggerNow(
  reg: OntologyRegistry,
  triggerId: string,
): Promise<TriggerFireResult[]> {
  const t = reg.triggers.find((x) => x.id === triggerId);
  if (!t) return [];
  return fireScan(reg, [t]);
}

export async function fireDatasetUpdated(
  reg: OntologyRegistry,
  datasetId: string,
): Promise<TriggerFireResult[]> {
  const watching = reg.triggers.filter(
    (t) => t.on.on === "dataset.updated" && t.on.dataset === datasetId,
  );
  return fireScan(reg, watching);
}
