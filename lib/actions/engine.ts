import type { ActionDef } from "@/lib/ontology/schema";
import { getObject, upsertObject } from "@/lib/ontology/store";

/**
 * 汎用アクションエンジン（server専用）。ActionDef を解釈して業務操作を実行する。
 * 特定の業務・状態名はコードに持たず、すべて defs/actions から受け取る。
 */

/** その型・状態で実行可能なアクション一覧（when ガードを満たすもの） */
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

/** アクションを実行（ガード再確認 → 効果を適用） */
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
