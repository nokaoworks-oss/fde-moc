import type { FlowDef, ActionDef, RuleDef } from "@/lib/ontology/schema";
import { applyAction, availableActions } from "@/lib/actions/engine";
import { applyRules } from "@/lib/rules/engine";

/**
 * 汎用フロー（合成）エンジン（server専用）。アクション部品を順に実行する。
 * 各ステップは applyAction のガードで守られ、実行できないステップはスキップ。
 * フローの中身（どの部品をどの順で）は defs にあり、コードに直書きしない。
 */

/** 今この瞬間に少なくとも1ステップ実行できるフロー（ボタン表示用） */
export function startableFlows(
  flows: FlowDef[],
  actions: ActionDef[],
  type: string,
  attrs: Record<string, unknown>,
): FlowDef[] {
  const avail = new Set(availableActions(actions, type, attrs).map((a) => a.id));
  return flows.filter(
    (f) => f.object === type && f.steps.some((s) => avail.has(s.action)),
  );
}

export async function runFlow(
  flows: FlowDef[],
  actions: ActionDef[],
  rules: RuleDef[],
  flowId: string,
  type: string,
  id: string,
): Promise<{ ok: boolean; ran: string[]; error?: string }> {
  const flow = flows.find((f) => f.id === flowId && f.object === type);
  if (!flow) return { ok: false, ran: [], error: "unknown flow" };

  const ran: string[] = [];
  for (const step of flow.steps) {
    const r = await applyAction(actions, step.action, type, id);
    if (r.ok) {
      ran.push(actions.find((a) => a.id === step.action)?.label ?? step.action);
    }
  }
  await applyRules(rules);
  return { ok: true, ran };
}
