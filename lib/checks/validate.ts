import type { CheckDef, ObjectDef } from "@/lib/ontology/schema";

/**
 * 検証ルールの参照が実在するかを調べる（純粋・store不要）。問題点の配列を返す（空なら健全）。
 *
 * **なぜ要るか。** 条件の属性名を間違えても、判定（`matchesAll`）は `attrs[不明な名前]` が
 * `undefined` になるだけで、ルールは「0件」＝緑に見える。壊れた検査と、
 * 本当に漏れが無い状態とが、画面上で区別できない。
 * 「挙げるだけで直さない」仕組みなので、挙がらないことが一番まずい失敗になる。
 *
 * `victim.consent_to_share` のような**リンク越しの指定も書けない**。
 * 検査は `object` を 1 つしか取らず、判定もそのインスタンスの属性しか見ないため、
 * 書いても黙って 0 件になる。ここで断る。
 */
export function validateCheck(def: CheckDef, objects: readonly ObjectDef[]): string[] {
  const obj = objects.find((o) => o.type === def.object);
  if (!obj) return [`check ${def.id}: 未知の object ${def.object}`];

  const attrs = new Set(obj.attributes.map((a) => a.name));
  const issues: string[] = [];
  const seen = (name: string, where: string) => {
    if (attrs.has(name)) return;
    if (name.includes("."))
      issues.push(
        `check ${def.id}: ${where} ${name} は型をまたぐ指定です。` +
          `検査は ${def.object} 1 つの属性しか見られません`,
      );
    else issues.push(`check ${def.id}: ${where} ${name} が ${def.object} に無し`);
  };

  for (const w of def.when) {
    seen(w.attribute, "条件属性");
    if (w.valueAttribute) seen(w.valueAttribute, "比較先の属性");
  }
  return issues;
}
