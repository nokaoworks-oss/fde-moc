import type { AttributeType, ObjectDef } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { readSource } from "@/lib/ingest";
import { reset, upsertObject, upsertLink } from "@/lib/ontology/store";
import { applyRules } from "@/lib/rules/engine";

/** 取込値を属性型に合わせて変換（最小限） */
function coerce(value: unknown, type: AttributeType): unknown {
  const s = String(value ?? "").trim();
  if (s === "") return undefined;
  if (type === "integer") return parseInt(s, 10);
  if (type === "number") return Number(s);
  if (type === "boolean") return ["true", "有", "yes", "1"].includes(s);
  return s;
}

/** 全パイプラインを実行: ストアを初期化し、defs に従って取込・正規化し、ルールを適用する */
export async function runAllPipelines(): Promise<
  { target: string; count: number }[]
> {
  const reg = await loadRegistry();
  const objIndex = indexObjects(reg.objects);
  await reset();

  const summary: { target: string; count: number }[] = [];
  for (const pl of reg.pipelines) {
    const objDef: ObjectDef | undefined = objIndex[pl.target];
    if (!objDef) continue;
    const typeOf = new Map(objDef.attributes.map((a) => [a.name, a.type]));
    const linkOf = new Map(objDef.links.map((l) => [l.name, l]));

    const rows = readSource(pl.source);
    for (const row of rows) {
      const id = String(row[pl.idColumn] ?? "").trim();
      if (!id) continue;

      const attrs: Record<string, unknown> = {};
      for (const m of pl.map) {
        const v = coerce(row[m.column], typeOf.get(m.attribute) ?? "string");
        if (v !== undefined) attrs[m.attribute] = v;
      }
      await upsertObject(pl.target, id, attrs);

      for (const lm of pl.linkMap) {
        const link = linkOf.get(lm.link);
        const toId = String(row[lm.column] ?? "").trim();
        if (!link || !toId) continue;
        await upsertLink({
          from_type: pl.target,
          from_id: id,
          name: link.name,
          to_type: link.to,
          to_id: toId,
        });
      }
    }
    summary.push({ target: pl.target, count: rows.length });
  }

  // 派生属性（支援金など）を defs のルールから再計算
  await applyRules(reg.rules);
  return summary;
}
