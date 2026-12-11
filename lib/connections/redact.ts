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
  // `valueFrom`（環境変数の **名前**）は秘匿値ではないので残す。
  // 落とすと、画面から保存し直したときに外部化の設定が黙って消える。
  const keysOnly = (hs: { key: string; value: string; valueFrom?: string }[]) =>
    hs.map((h) => ({ key: h.key, value: "", ...(h.valueFrom ? { valueFrom: h.valueFrom } : {}) }));
  // headers が無い形で来ても落ちないようにする（伏せる側に倒すため、型より緩く受ける）
  const withKeysOnly = <T extends { headers?: { key: string; value: string; valueFrom?: string }[] }>(
    x: T,
  ): T => ({ ...x, headers: keysOnly(x.headers ?? []) });
  return {
    ...reg,
    // ファイル連携にはヘッダが無いので落とすものも無い。
    //
    // **判定は「file でなければ伏せる」にする。**「rest のときだけ伏せる」にすると、
    // 種別が欠けた値が来たときに **伏せずに素通りする**。ここは落とし忘れが
    // そのまま漏洩になる場所なので、分からないものは伏せる側へ倒す。
    connections: reg.connections.map((c) => ({
      ...c,
      // 受信が無い接続（送信だけ）には伏せるものも無い。
      ...(c.source
        ? { source: c.source.kind === "file" ? c.source : withKeysOnly(c.source) }
        : {}),
      ...(c.outbound
        ? { outbound: c.outbound.kind === "file" ? c.outbound : withKeysOnly(c.outbound) }
        : {}),
    })),
  };
}
