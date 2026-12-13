import { search, SEARCH_LIMIT } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { filterReadable } from "@/lib/accounts/context";

export type SearchHit = { type: string; typeLabel: string; id: string; title: string };

/**
 * 全オブジェクト横断検索（server専用）。API と検索画面が同じ関門を通るよう 1 か所に置く。
 *
 * 横断検索は型をまたぐ。**ここで絞らないと、配っていない型・配っていない地区の氏名が
 * 検索結果のタイトルとして出てしまう。**
 *
 * `capped`: DB から取った件数が上限に達した（＝まだ続きがあるかもしれない）。
 * 権限で落とすのは取ったあとなので、返った件数から「全部で何件」とは言えない。
 */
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
