import { loadRegistry } from "@/lib/defs/loader";
import {
  indexObjects,
  type ObjectDef,
  type ActionDef,
  type FlowDef,
} from "@/lib/ontology/schema";
import { getObject, getLinksFrom, getLinksTo } from "@/lib/ontology/store";
import { availableActions } from "@/lib/actions/engine";
import { startableFlows } from "@/lib/flows/engine";
import {
  renderAvailableDocuments,
  type RenderedDocument,
} from "@/lib/documents/render";

/** オブジェクト詳細＋前後リンク＋実行可能アクションを解決する共通ロジック（server専用） */
export type ObjectDetail = {
  type: string;
  id: string;
  def: ObjectDef;
  attrs: Record<string, unknown>;
  outgoing: { label: string; to_type: string; to_id: string; title: string }[];
  incoming: { label: string; from_type: string; from_id: string; title: string }[];
  actions: ActionDef[];
  flows: FlowDef[];
  documents: RenderedDocument[];
};

export async function getObjectDetail(
  type: string,
  id: string,
): Promise<ObjectDetail | null> {
  const obj = await getObject(type, id);
  if (!obj) return null;

  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);
  const def = idx[type];
  if (!def) return null;

  const titleOf = async (t: string, oid: string) => {
    const d = idx[t];
    const o = await getObject(t, oid);
    const ta = d?.titleAttribute;
    return ta && o?.attrs[ta] ? String(o.attrs[ta]) : oid;
  };

  const outgoing = await Promise.all(
    (await getLinksFrom(type, id)).map(async (l) => ({
      label: def.links.find((x) => x.name === l.name)?.label ?? l.name,
      to_type: l.to_type,
      to_id: l.to_id,
      title: await titleOf(l.to_type, l.to_id),
    })),
  );
  const incoming = await Promise.all(
    (await getLinksTo(type, id)).map(async (l) => ({
      label: idx[l.from_type]?.label ?? l.from_type,
      from_type: l.from_type,
      from_id: l.from_id,
      title: await titleOf(l.from_type, l.from_id),
    })),
  );

  const actions = availableActions(reg.actions, type, obj.attrs);
  const flows = startableFlows(reg.flows, reg.actions, type, obj.attrs);
  const documents = await renderAvailableDocuments(reg, type, id, obj.attrs);
  return {
    type,
    id,
    def,
    attrs: obj.attrs,
    outgoing,
    incoming,
    actions,
    flows,
    documents,
  };
}
