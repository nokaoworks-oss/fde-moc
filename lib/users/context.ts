/**
 * 現在の利用者の解決。server 専用の共通部品。
 *
 * 変更履歴に「誰が」を残すために要る。認証がある運用ではセッションの本人を使い、
 * 認証の無い単体インストールでは画面で選んだ名前を cookie で持つ（本人確認ではない）。
 *
 * 認証があるときに cookie を見ないのが肝。見てしまうと、cookie を書き換えるだけで
 * 他人の名前で履歴を残せる ―― 履歴が「誰が変えたか」の証拠でなくなる。
 * ブランチ解決（lib/branches/context.ts）と同じ構え。
 */

export const USER_COOKIE = "fdemoc_user";
/** 利用者が選ばれていないときの記録値。空文字にすると「記録漏れ」と区別できない。 */
export const UNKNOWN_USER = "未設定";

/** 表示と記録にしか使わないので、長さと制御文字だけ見る。 */
export function isValidUserName(name: string): boolean {
  if (name.length === 0 || name.length > 50) return false;
  for (const ch of name) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x20 || c === 0x7f) return false; // 制御文字は記録・表示を壊す
  }
  return true;
}

/** 現在の利用者。未設定・リクエスト外はすべて「未設定」に倒す。 */
export async function currentUser(): Promise<string> {
  const { isAuthConfigured, currentSession } = await import("@/lib/auth/session");
  if (isAuthConfigured()) {
    const session = await currentSession().catch(() => null);
    if (!session) return UNKNOWN_USER;
    // 氏名が分からなければメールで代える。履歴の「誰が」を空にしないための受け皿で、
    // **名簿の氏名には使わない**（あちらは空のままにして「まだ知らない」を見せる）
    return session.displayName || session.email || UNKNOWN_USER;
  }
  try {
    const { cookies } = await import("next/headers");
    const name = decodeURIComponent((await cookies()).get(USER_COOKIE)?.value ?? "");
    return isValidUserName(name) ? name : UNKNOWN_USER;
  } catch {
    // リクエストスコープ外（テスト・ビルド時・バッチ）
    return UNKNOWN_USER;
  }
}
