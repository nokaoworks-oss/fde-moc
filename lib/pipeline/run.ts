import type { AttributeType, ObjectDef } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { readSource } from "@/lib/ingest";
import {
  reset,
  upsertObject,
  upsertLink,
  getObjects,
  getLinksFrom,
} from "@/lib/ontology/store";
import { computePayment } from "@/lib/rules/payment";

/** 取込値を属性型に合わせて変換（最小限） */
function coerce(value: unknown, type: AttributeType): unknown {
  const s = String(value ?? "").trim();
  if (s === "") return undefined;
  if (type === "integer") return parseInt(s, 10);
  if (type === "number") return Number(s);
  if (type === "boolean") return ["true", "有", "yes", "1"].includes(s);
  return s;
}

/** 全パイプラインを実行: ストアを初期化し、defs に従って取込・正規化する */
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

  await recomputePayments();
  return summary;
}

/**
 * 連鎖再計算: support_payment → cert → survey の被害程度から支給区分/額を導出。
 * 被害程度が変わったら呼び直すだけで支援金が追従する（F5）。
 */
export async function recomputePayments(): Promise<number> {
  const payments = await getObjects("support_payment");
  let updated = 0;
  for (const pay of payments) {
    const certLink = (await getLinksFrom("support_payment", pay.id)).find(
      (l) => l.name === "cert",
    );
    if (!certLink) continue;
    const surveyLink = (
      await getLinksFrom("damage_cert", certLink.to_id)
    ).find((l) => l.name === "survey");
    if (!surveyLink) continue;
    const surveys = await getObjects("damage_survey");
    const survey = surveys.find((s) => s.id === surveyLink.to_id);
    // 再調査後の被害程度があればそれを優先（第2次調査の動的属性）
    const level =
      (survey?.attrs["damage_level_revised"] as string | undefined) ||
      (survey?.attrs["damage_level"] as string | undefined);

    const result = computePayment(level);
    pay.attrs["payment_category"] = result.category;
    pay.attrs["amount"] = result.amount;
    await upsertObject("support_payment", pay.id, pay.attrs);
    updated++;
  }
  return updated;
}
