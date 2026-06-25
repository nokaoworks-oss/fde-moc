import { applyDiff, readObjectDef } from "@/lib/defs/loader";
import { setAttributeForAll } from "@/lib/ontology/store";
import { recomputePayments } from "@/lib/pipeline/run";
import type { OntologyDiff } from "@/lib/ai/types";

// id から決定的に enum 値を選ぶ（チャートが分布として動くようにバックフィル）
function deterministicPick(id: string, options: string[]): string {
  const h = [...id].reduce((s, c) => s + c.charCodeAt(0), 0);
  return options[h % options.length];
}

/**
 * Ontology 差分の適用（共通ロジック）。AI確定もノーコードの属性追加もここを通る。
 * 1) defs に属性を追記、2) 既存データへ値をバックフィル、3) 支援金を再算定。
 * これによりスキーマ駆動UI・ダッシュボードが即座に追従する。
 */
export async function applyOntologyDiff(
  diff: OntologyDiff,
): Promise<{ objectType: string; added: string[] }[]> {
  const applied = await applyDiff(diff);

  for (const { objectType, added } of applied) {
    if (added.length === 0) continue;
    const def = await readObjectDef(objectType);
    for (const name of added) {
      // 第2次調査の「再調査後の被害程度」は手動操作で設定するためバックフィルしない
      if (objectType === "damage_survey" && name === "damage_level_revised") continue;
      const attr = def.attributes.find((a) => a.name === name);
      if (!attr) continue;
      if (attr.type === "boolean") {
        await setAttributeForAll(objectType, name, () => false);
      } else if (attr.type === "enum" && attr.options?.length) {
        await setAttributeForAll(objectType, name, (o) =>
          deterministicPick(o.id, attr.options!),
        );
      }
    }
  }

  await recomputePayments();
  return applied;
}
