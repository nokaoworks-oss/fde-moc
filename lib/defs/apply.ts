import { applyDiff, loadRegistry } from "@/lib/defs/loader";
import { applyRules } from "@/lib/rules/engine";
import type { OntologyDiff } from "@/lib/ai/types";

/**
 * Ontology 差分の適用（共通ロジック）。AI確定もノーコードの属性追加もここを通る。
 * 1) defs に属性を追記（スキーマ駆動UIが自動追従）、2) defs のルールを再適用。
 *
 * 値の捏造（バックフィル）はしない。追加した属性は値が未設定のまま現れ、
 * 実データ（取込/手入力）で埋まる。＝ 汎用エンジンと個別データ依存を混ぜない。
 */
export async function applyOntologyDiff(
  diff: OntologyDiff,
): Promise<{ objectType: string; added: string[] }[]> {
  const applied = await applyDiff(diff);
  const reg = await loadRegistry();
  await applyRules(reg.rules);
  return applied;
}
