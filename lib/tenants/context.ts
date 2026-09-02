import { AsyncLocalStorage } from "node:async_hooks";
import { isAuthConfigured, requireSession } from "@/lib/auth/session";
import { LOCAL_TENANT } from "./id";

/**
 * 現在の作業空間（テナント）の解決。server 専用の共通部品。
 *
 * ブランチ解決（lib/branches/context.ts）と同じ構えをもう一段重ねる。
 * 呼び出し側にテナント引数を配らず、**物理パスの解決 1 か所**（lib/storage/paths.ts）で
 * 畳むことで、既存のストア・エンジン群を無改修のまま複数テナント対応にする。
 *
 * 単位を「利用者」ではなく「作業空間」にしているのは、席をまとめて買う契約があるため。
 * 利用者ごとに分けると、同じ会社の 5 人が 5 つの別々の基盤を持つことになり、
 * チームで使うという前提が壊れる。誰がどの作業空間かは発行元のプロフィールが持つ。
 *
 * 解決順: runWithTenant の明示指定 → セッション → LOCAL_TENANT。
 *
 * ここが認可の関門でもある。Next 16 の proxy（旧 middleware）は公式に
 * 「認可の解決策として使うな」とされている（実行が先行するだけで、
 * 直接叩かれる経路は素通りする）ので、**データの置き場所を決める瞬間**に置く。
 * 永続データへの読み書きは必ずパス解決を通るので、経路の付け忘れが起きない。
 */

// 置き場（lib/storage/paths.ts）と検証（lib/auth/session.ts）が同じものを見るように再輸出する
export { LOCAL_TENANT, isValidTenantId } from "./id";

const als = new AsyncLocalStorage<string>();

/** テナントを明示して実行する（テスト・リクエストスコープ外のバッチ用）。 */
export function runWithTenant<T>(tenant: string, fn: () => T): T {
  return als.run(tenant, fn);
}

/**
 * 現在の作業空間。
 *
 * 認証運用では、入れない人はここで落とす（NotAuthenticatedError / NotEntitledError）。
 * 素通りさせて空の結果を返すと「データが無い」と「見せてもらえない」が区別できず、
 * 権限の穴に気づけなくなる。
 *
 * リクエストの外（ビルド時のプリレンダ・テスト・バッチ）は単体インストール扱い。
 * そこには応対すべき利用者がいないので、判定する対象がない。単体インストールの
 * 置き場はテナントの置き場と別なので、これで他社のデータに触ることはない。
 */
export async function currentTenant(): Promise<string> {
  const explicit = als.getStore();
  if (explicit) return explicit;
  if (!isAuthConfigured()) return LOCAL_TENANT;
  if (!(await inRequestScope())) return LOCAL_TENANT;
  return (await requireSession()).tenantId;
}

/** リクエストの中かどうか（cookies() が使えるか）で判定する。 */
async function inRequestScope(): Promise<boolean> {
  try {
    const { cookies } = await import("next/headers");
    await cookies();
    return true;
  } catch {
    return false;
  }
}
