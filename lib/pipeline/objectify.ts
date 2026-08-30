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

/**
 * オブジェクト化（server専用）: データセット→オントロジーの橋渡し（パイプライン最終段）。
 * 列→属性/ID/リンクのマッピング（defs/pipelines の objectify 定義）に従い、
 * オブジェクト型（無ければ自動作成・不足属性は origin="pipeline" で追加）と
 * インスタンスを生成する。
 *
 * 書き戻しとの共存（origin分離）: インスタンスは ID 単位の**マージupsert**。
 * マッピングされた属性キーだけを上書きし、業務アプリ/手入力で付いた他の属性は保持する。
 * 元データから行が消えても既存インスタンスは削除しない（業務データを失わない）。ただし
 * replace=true の型（パイプラインが唯一の生成元。仕訳・伝票など）は消えた行を洗い替える。
 * リンクは同名リンクを洗い替え（重複辺を作らない）。
 */

export type ObjectifyDef = Extract<PipelineDef, { kind: "objectify" }>;

const ALL_ROWS = 1_000_000; // 全件オブジェクト化する（デモ規模の上限）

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

  // 対象オブジェクト型: 無ければ作成、マップ先の属性が不足なら追加（origin=pipeline）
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

  // リンクは既存定義が前提（to 型を推測で作らない）。無ければ明確に失敗させる。
  const linkOf = new Map(objDef.links.map((l) => [l.name, l]));
  for (const lm of def.linkMap)
    if (!linkOf.has(lm.link))
      throw new Error(`リンク「${lm.link}」が型 ${def.target} に未定義です（先に関係を追加してください）`);

  const attrTypeOf = new Map(objDef.attributes.map((a) => [a.name, a.type]));

  // 既存インスタンスは 1 回だけ読む。1 行ごとに引き当てると、件数に比例して遅くなる
  // （2万行のオブジェクト化に 105 秒かかっていた原因）。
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
    // マージupsert: マップ属性のみ上書きし、アプリ/手入力由来の属性を保持する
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
  // リンクは洗い替え（重複辺を作らない）。名前ごとに一括で消してから一括で張る
  for (const lm of def.linkMap) {
    const link = linkOf.get(lm.link);
    if (!link) continue;
    await deleteLinksFromMany(def.target, touchedIds, link.name);
  }
  await upsertLinks(newLinks);

  // 洗い替え指定なら、元データから消えた行のインスタンスを削除する
  let removed = 0;
  if (def.replace) {
    const ids = ds.rows.map((r) => String(r[def.idColumn] ?? "").trim()).filter(Boolean);
    removed = await deleteObjectsNotIn(def.target, ids);
  }

  // 派生属性（defs/rules）を再計算
  await applyRules(reg.rules);

  // 新しく生まれたインスタンスの object.created を発火する。
  // 取込→パイプライン経由で作られたオブジェクトも自動化の対象にするため（人手作成だけが
  // 対象では、実運用のほとんどを占める連携由来のデータに自動化が効かない）。
  if (created.length && reg.triggers.some((t) => t.on.on === "object.created" && t.on.object === def.target)) {
    for (const id of created) {
      const now = await getObject(def.target, id);
      await fireInstanceTriggers(reg, "object.created", def.target, id, now?.attrs ?? {}, null);
    }
  }
  return { target: def.target, count, removed };
}
