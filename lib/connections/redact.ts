import type { OntologyRegistry } from "@/lib/ontology/schema";

/**
 * クライアントへ定義をそのまま返す前に、接続の認証ヘッダの **値** を落とす。
 *
 * 接続画面は以前からヘッダの名前しか渡していないのに、`GET /api/registry` が
 * 定義を丸ごと返していたため、同じ作業空間の利用者が API キーを読めた。
 * **定義をまとめてクライアントに返す口はここを通す** ―― 口を増やすたびに
 * 落とし忘れるので、落とす処理を 1 か所に置く。
 */
export function redactRegistry(reg: OntologyRegistry): OntologyRegistry {
  const keysOnly = (hs: { key: string; value: string }[]) =>
    hs.map((h) => ({ key: h.key, value: "" }));
  return {
    ...reg,
    connections: reg.connections.map((c) => ({
      ...c,
      source: { ...c.source, headers: keysOnly(c.source.headers) },
      ...(c.outbound
        ? { outbound: { ...c.outbound, headers: keysOnly(c.outbound.headers) } }
        : {}),
    })),
  };
}
