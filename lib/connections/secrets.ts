import type { ConnectorHeader } from "@/lib/ontology/schema";
import { currentTenant } from "@/lib/tenants/context";
import { LOCAL_TENANT } from "@/lib/tenants/id";

/**
 * 接続ヘッダを、実際に送る形へ解決する。
 *
 * 秘匿値の読み出しは `lookup` に委ねる（既定は環境変数）。
 * **非同期にしてあるのは、製品版の読み出し先が通信を伴うから**（Secrets Manager）。
 * ここを同期で固めると、乗り換えのときに呼び出し側まで非同期化が波及する。
 *
 * `valueFrom` は環境変数名で、値はここで初めて読む ―― 定義（Git 管理下）には名前しか残らない。
 *
 * **環境変数が無ければ送らずに止める。** 空のヘッダで投げると、相手は 401 を返すか、
 * 認証なしの応答をそのまま返す。後者だと **中身の違うデータが静かに取り込まれる**。
 * 「設定し忘れ」は、うるさく壊れたほうが直る。
 *
 * 受信・送信の両方がここを通る ―― 片方だけ直すと、直していない側から秘匿値が漏れる。
 */
export type SecretLookup = (name: string) => Promise<string | undefined>;

export async function resolveHeaders(
  headers: ConnectorHeader[],
  lookup: SecretLookup = async (name) => process.env[name],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const h of headers) {
    if (!h.valueFrom) {
      out[h.key] = h.value;
      continue;
    }
    const v = await lookup(h.valueFrom);
    if (v === undefined || v === "") {
      missing.push(h.valueFrom);
      continue;
    }
    out[h.key] = v;
  }
  if (missing.length > 0) {
    throw new Error(
      `環境変数が設定されていません: ${missing.join(", ")} ―― 値を設定するまで接続しません`,
    );
  }
  return out;
}

/**
 * 定義に秘匿値が直書きされていないかを見る。**直さない。挙げるだけ。**
 *
 * 何が秘匿かは機械には決められないので、値が入っている認証系のヘッダ名を挙げるに留める。
 * 値そのものは返さない（これを呼ぶ側が画面やログに出すため）。
 */
const SECRETISH = /^(authorization|x-api-key|api-key|x-auth-token|cookie|proxy-authorization)$/i;

export function literalSecretHeaders(headers: ConnectorHeader[]): string[] {
  return headers.filter((h) => !h.valueFrom && h.value !== "" && SECRETISH.test(h.key)).map((h) => h.key);
}

/**
 * 秘匿値を読み出す口。server 専用。
 *
 * いまは環境変数から読む。製品版（AWS 上のマルチテナント）では Secrets Manager に
 * なるが、**変わるのはこの関数の中身だけ**で、`resolveHeaders` も呼び出し側も触らない。
 *
 * **環境変数はプロセス単位なので、そのままではテナントごとの鍵を持てない。**
 * 作業空間ごとに名前を分けておかないと、ある作業空間が宣言した `valueFrom` で
 * 別の作業空間の鍵を読み出せてしまう ―― `valueFrom` は defs に書かれ、
 * **その作業空間の利用者が画面から編集できる**ので、名前を自由に選べる。
 * これは「入ってよいかを判定するものを、入る側が書き換えられてはいけない」と同じ形。
 *
 * よって前置きは **ここで付ける**。要求の本文からも defs からも取らない。
 *
 * 単体インストール（LOCAL_TENANT）は前置きしない ―― 手元の `.env.local` に
 * 書いてある名前がそのまま通らなくなると、既存の設定が黙って動かなくなる。
 */
export async function secretLookup(): Promise<SecretLookup> {
  const tenant = await currentTenant();
  if (tenant === LOCAL_TENANT) return async (name) => process.env[name];
  const prefix = `FDEMOC_TENANT_${tenant}__`;
  return async (name) => process.env[`${prefix}${name}`];
}

/**
 * 接続ヘッダを、現在の作業空間の鍵で解決する。
 * `resolveHeaders` を直に呼ぶのはテストだけで、実行時はこちらを通す。
 */
export async function resolveHeadersForTenant(
  headers: ConnectorHeader[],
): Promise<Record<string, string>> {
  return resolveHeaders(headers, await secretLookup());
}
