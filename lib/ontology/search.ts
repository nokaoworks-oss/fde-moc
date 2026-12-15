import { search, SEARCH_LIMIT } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { filterReadable } from "@/lib/accounts/context";

export type SearchHit = { type: string; typeLabel: string; id: string; title: string };

export async function searchReadable(
  q: string,
): Promise<{ results: SearchHit[]; capped: boolean }> {
  const raw = await search(q);
  const hits = await filterReadable(raw);
  const idx = indexObjects((await loadRegistry()).objects);
  const results = hits.map((h) => {
    const def = idx[h.type];
    const title =
      def?.titleAttribute && h.attrs[def.titleAttribute]
        ? String(h.attrs[def.titleAttribute])
        : h.id;
    return { type: h.type, typeLabel: def?.label ?? h.type, id: h.id, title };
  });
  return { results, capped: raw.length >= SEARCH_LIMIT };
}
