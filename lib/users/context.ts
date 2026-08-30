/**
 * 現在の利用者の解決。server 専用の共通部品。
 *
 * 変更履歴に「誰が」を残すために要る。いまは認証が無いので画面で選んだ名前を
 * cookie で持つだけ（本人確認ではない）。認証を入れたときは **この 1 箇所だけ**を
 * セッションから取るように差し替えれば、記録側は無改修で本物になる。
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
  try {
    const { cookies } = await import("next/headers");
    const name = decodeURIComponent((await cookies()).get(USER_COOKIE)?.value ?? "");
    return isValidUserName(name) ? name : UNKNOWN_USER;
  } catch {
    // リクエストスコープ外（テスト・ビルド時・バッチ）
    return UNKNOWN_USER;
  }
}
