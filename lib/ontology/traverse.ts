import { getLinksFrom, getObject } from "@/lib/ontology/store";

/**
 * リンク・チェーンの汎用走査（server専用）。ルール算定・帳票差し込みなど、
 * 「対象から via のリンクを順に辿って関連オブジェクトの値を読む」処理の単一の真実。
 */

/** type/id から via のリンクを順に辿り、到達オブジェクトの type/id を返す（辿れなければ null）。 */
export async function resolveVia(
  type: string,
  id: string,
  via: string[],
): Promise<{ type: string; id: string } | null> {
  let cur = { type, id };
  for (const linkName of via) {
    const link = (await getLinksFrom(cur.type, cur.id)).find(
      (l) => l.name === linkName,
    );
    if (!link) return null;
    cur = { type: link.to_type, id: link.to_id };
  }
  return cur;
}

/** via を辿った先のオブジェクトから 1 属性を読む（到達不能・未設定は undefined）。 */
export async function readAttrVia(
  type: string,
  id: string,
  via: string[],
  attribute: string,
): Promise<unknown> {
  const resolved = await resolveVia(type, id, via);
  if (!resolved) return undefined;
  const obj = await getObject(resolved.type, resolved.id);
  return obj?.attrs[attribute];
}
