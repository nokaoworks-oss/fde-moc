import type { CheckDef, ObjectDef } from "@/lib/ontology/schema";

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
