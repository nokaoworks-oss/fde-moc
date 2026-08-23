import type {
  TriggerDef,
  TriggerEffect,
  OntologyRegistry,
} from "@/lib/ontology/schema";
import { applyAction } from "@/lib/actions/engine";
import { runFlow } from "@/lib/flows/engine";
import { applyRules } from "@/lib/rules/engine";
import { getObjects } from "@/lib/ontology/store";

/**
 * 汎用トリガーエンジン（server専用）。
 *
 * SaaS 王道の「(イベント × フィルタ) → 後続処理」を解釈する。何をどの状態のとき起こすかは
 * すべて defs/triggers から受け取り、特定業務・状態名・アクション名をコードに直書きしない。
 *
 * ループ安全: 効果は applyAction / runFlow を lib レベルで直接呼ぶ（APIを再入しない）。
 * トリガー発火の中からトリガーを再発火させない＝1波のみ。連鎖は defs/flows で明示的に組む。
 */

type Attrs = Record<string, unknown>;

/** フィルタ条件（when）が現在の属性で成立するか。 */
function filterHolds(when: TriggerDef["when"], attrs: Attrs): boolean {
  return when.every((f) => String(attrs[f.attribute] ?? "") === String(f.equals));
}

/** 効果を対象インスタンスに適用（既存アクション/フローを再利用）。実行した表示名を返す。 */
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

/**
 * インスタンス発火: あるオブジェクトが作成/更新されたときに、そのインスタンスへ効果を適用する。
 * object.changed は「フィルタが今成立し、かつ prev では成立していなかった」＝状態がその値に
 * 変化した瞬間だけ発火する（同じ値の再保存では発火しない）。
 */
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
    // 更新イベントは「今成立・前は非成立」= その状態への遷移時のみ（多重発火を防ぐ）
    if (event === "object.changed" && prev && filterHolds(t.when, prev)) continue;
    const ran = await applyEffect(reg, t.effect, type, id);
    if (ran) fired.push({ trigger: t.label, target: id, ran });
  }
  if (fired.length) await applyRules(reg.rules);
  return fired;
}

/**
 * 走査発火: 対象オブジェクト型の全インスタンスから、フィルタ成立分に効果を適用する。
 * schedule / webhook / dataset.updated / object.created の「一括評価」に使う。
 */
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

/** 単一トリガーを今すぐ評価（手動「今すぐ実行」/ schedule のモック / webhook 用）。 */
export async function fireTriggerNow(
  reg: OntologyRegistry,
  triggerId: string,
): Promise<TriggerFireResult[]> {
  const t = reg.triggers.find((x) => x.id === triggerId);
  if (!t) return [];
  return fireScan(reg, [t]);
}

/** データセット更新イベント: そのデータセットを監視する全トリガーを走査発火する。 */
export async function fireDatasetUpdated(
  reg: OntologyRegistry,
  datasetId: string,
): Promise<TriggerFireResult[]> {
  const watching = reg.triggers.filter(
    (t) => t.on.on === "dataset.updated" && t.on.dataset === datasetId,
  );
  return fireScan(reg, watching);
}
