import type { ConnectionDef } from "@/lib/ontology/schema";

/**
 * テストから REST の設定を取り出す。
 *
 * コネクタが rest / file の union になったので、テストで `source.headers` を
 * 直に触れなくなった。**テスト側で型を広げる（as any）のは避ける** ――
 * 種別を間違えたテストが通ってしまい、何を確かめているのか分からなくなる。
 */
export function restSource(c: ConnectionDef) {
  if (c.source?.kind !== "rest") throw new Error("REST の接続ではありません");
  return c.source;
}

export function restOutboundOf(c: ConnectionDef) {
  if (c.outbound?.kind !== "rest") throw new Error("REST の送信設定ではありません");
  return c.outbound;
}

/**
 * 種別を問わずヘッダだけ見る。伏せ字の確認用 ――
 * 伏せ字は「種別が分からなくても効くこと」を確かめたいので、ここで種別を要求しない。
 */
export function headersOf(x: unknown): { key: string; value: string }[] {
  return ((x as { headers?: { key: string; value: string }[] })?.headers ?? []);
}
