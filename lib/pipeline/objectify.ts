import type { PipelineDef } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import {
  loadRegistry,
  createObjectDef,
  applyDiff,
} from "@/lib/defs/loader";
import {
  getObject,
  getObjects,
  upsertObjects,
  upsertLinks,
  deleteLinksFromMany,
  deleteObjectsNotIn,
  type StoredLink,
} from "@/lib/ontology/store";
import { getDataset } from "@/lib/datasets/store";
import { applyRules } from "@/lib/rules/engine";
import { fireInstanceTriggers } from "@/lib/triggers/engine";
import { coerce } from "@/lib/pipeline/run";

export type ObjectifyDef = Extract<PipelineDef, { kind: "objectify" }>;

const ALL_ROWS = 1_000_000;

export async function runObjectify(
  def: ObjectifyDef,
): Promise<{ target: string; count: number; removed: number }> {
  const ds = await getDataset(def.source, ALL_ROWS);
  if (!ds) throw new Error(`データセット(${def.source})が見つかりません`);
  const colType = new Map(ds.meta.columns.map((c) => [c.name, c.type]));
  if (!colType.has(def.idColumn))
    throw new Error(`ID列「${def.idColumn}」が ${ds.meta.name} に無い`);
  for (const m of def.map)
    if (!colType.has(m.column))
      throw new Error(`列「${m.column}」が ${ds.meta.name} に無い`);
  for (const lm of def.linkMap)
    if (!colType.has(lm.column))
      throw new Error(`リンク列「${lm.column}」が ${ds.meta.name} に無い`);

  let reg = await loadRegistry();
  let objDef = indexObjects(reg.objects)[def.target];
  if (!objDef) {
    objDef = await createObjectDef({
      type: def.target,
      label: def.targetLabel ?? def.target,
      attributes: [],
      links: [],
    });
  }
  const existingAttrs = new Set(objDef.attributes.map((a) => a.name));
  const missing = def.map.filter((m) => !existingAttrs.has(m.attribute));
  if (missing.length > 0) {
    await applyDiff({
      addAttributes: missing.map((m) => ({
        objectType: def.target,
        attribute: {
          name: m.attribute,
          label: m.label ?? m.attribute,
          type: colType.get(m.column) ?? "string",
          origin: "pipeline" as const,
        },
      })),
    });
    reg = await loadRegistry();
    objDef = indexObjects(reg.objects)[def.target];
  }

  const linkOf = new Map(objDef.links.map((l) => [l.name, l]));
  for (const lm of def.linkMap)
    if (!linkOf.has(lm.link))
      throw new Error(`リンク「${lm.link}」が型 ${def.target} に未定義です（先に関係を追加してください）`);

  const attrTypeOf = new Map(objDef.attributes.map((a) => [a.name, a.type]));

  const before = new Map((await getObjects(def.target)).map((o) => [o.id, o.attrs]));

  const created: string[] = [];
  const toWrite: { id: string; attrs: Record<string, unknown> }[] = [];
  const touchedIds: string[] = [];
  const newLinks: StoredLink[] = [];
  let count = 0;
  for (const row of ds.rows) {
    const id = String(row[def.idColumn] ?? "").trim();
    if (!id) continue;

    const mapped: Record<string, unknown> = {};
    for (const m of def.map) {
      const v = coerce(row[m.column], attrTypeOf.get(m.attribute) ?? "string");
      if (v !== undefined) mapped[m.attribute] = v;
    }
    const existing = before.get(id);
    if (!existing) created.push(id);
    toWrite.push({ id, attrs: { ...existing, ...mapped } });
    touchedIds.push(id);

    for (const lm of def.linkMap) {
      const link = linkOf.get(lm.link);
      if (!link) continue;
      const toId = String(row[lm.column] ?? "").trim();
      if (toId)
        newLinks.push({
          from_type: def.target,
          from_id: id,
          name: link.name,
          to_type: link.to,
          to_id: toId,
        });
    }
    count++;
  }

  await upsertObjects(def.target, toWrite);
  for (const lm of def.linkMap) {
    const link = linkOf.get(lm.link);
    if (!link) continue;
    await deleteLinksFromMany(def.target, touchedIds, link.name);
  }
  await upsertLinks(newLinks);

  let removed = 0;
  if (def.replace) {
    const ids = ds.rows.map((r) => String(r[def.idColumn] ?? "").trim()).filter(Boolean);
    removed = await deleteObjectsNotIn(def.target, ids);
  }

  await applyRules(reg.rules);

  if (created.length && reg.triggers.some((t) => t.on.on === "object.created" && t.on.object === def.target)) {
    for (const id of created) {
      const now = await getObject(def.target, id);
      await fireInstanceTriggers(reg, "object.created", def.target, id, now?.attrs ?? {}, null);
    }
  }
  return { target: def.target, count, removed };
}
