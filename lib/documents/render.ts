import type { DocumentDef, OntologyRegistry } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { getObject } from "@/lib/ontology/store";
import { resolveVia } from "@/lib/ontology/traverse";
import { cellText } from "@/lib/format";

/**
 * 汎用帳票レンダラ（server専用）。DocumentDef の差し込み欄を実データへ解決する。
 * 値は via リンクを辿って読み、到達オブジェクトの属性定義で整形する。
 * 文言・型名・金額はコードに持たず、すべて defs/documents から受け取る。
 */

export type RenderedField = { label: string; value: string };
export type RenderedDocument = {
  id: string;
  label: string;
  fields: RenderedField[];
  note?: string;
};

/** 対象オブジェクトの状態で発行可能な帳票（when ガードを満たすもの）。 */
export function availableDocuments(
  documents: DocumentDef[],
  type: string,
  attrs: Record<string, unknown>,
): DocumentDef[] {
  return documents.filter(
    (d) =>
      d.object === type &&
      d.when.every((g) => String(attrs[g.attribute] ?? "") === String(g.equals)),
  );
}

/** 帳票テンプレートを 1 件、対象オブジェクトに対して描画する（発行不可なら null）。 */
export async function renderDocument(
  reg: OntologyRegistry,
  doc: DocumentDef,
  id: string,
): Promise<RenderedDocument | null> {
  const idx = indexObjects(reg.objects);
  const obj = await getObject(doc.object, id);
  if (!obj) return null;
  const passes = doc.when.every(
    (g) => String(obj.attrs[g.attribute] ?? "") === String(g.equals),
  );
  if (!passes) return null;

  const fields: RenderedField[] = [];
  for (const f of doc.fields) {
    const resolved = await resolveVia(doc.object, id, f.via);
    const target = resolved
      ? await getObject(resolved.type, resolved.id)
      : null;
    const attrDef = resolved
      ? idx[resolved.type]?.attributes.find((a) => a.name === f.attribute)
      : undefined;
    fields.push({
      label: f.label,
      value: cellText(attrDef, target?.attrs[f.attribute]),
    });
  }
  return { id: doc.id, label: doc.label, fields, note: doc.note };
}

/** 対象オブジェクトに対して発行可能な帳票をすべて描画して返す。 */
export async function renderAvailableDocuments(
  reg: OntologyRegistry,
  type: string,
  id: string,
  attrs: Record<string, unknown>,
): Promise<RenderedDocument[]> {
  const docs = availableDocuments(reg.documents, type, attrs);
  const out: RenderedDocument[] = [];
  for (const d of docs) {
    const r = await renderDocument(reg, d, id);
    if (r) out.push(r);
  }
  return out;
}
