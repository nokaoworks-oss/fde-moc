import type { ActionDef } from "@/lib/ontology/schema";
import { getObject, upsertObject } from "@/lib/ontology/store";

export function availableActions(
  actions: ActionDef[],
  type: string,
  attrs: Record<string, unknown>,
): ActionDef[] {
  return actions.filter(
    (a) =>
      a.object === type &&
      a.when.every((g) => String(attrs[g.attribute] ?? "") === String(g.equals)),
  );
}

export async function applyAction(
  actions: ActionDef[],
  actionId: string,
  type: string,
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const action = actions.find((a) => a.id === actionId && a.object === type);
  if (!action) return { ok: false, error: "unknown action" };

  const obj = await getObject(type, id);
  if (!obj) return { ok: false, error: "not found" };

  const ok = action.when.every(
    (g) => String(obj.attrs[g.attribute] ?? "") === String(g.equals),
  );
  if (!ok) return { ok: false, error: "現在の状態では実行できません" };

  for (const s of action.set) obj.attrs[s.attribute] = s.value;
  await upsertObject(type, id, obj.attrs);
  return { ok: true };
}
