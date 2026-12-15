export const USER_COOKIE = "fdemoc_user";
export const UNKNOWN_USER = "未設定";

export function isValidUserName(name: string): boolean {
  if (name.length === 0 || name.length > 50) return false;
  for (const ch of name) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x20 || c === 0x7f) return false;
  }
  return true;
}

export async function currentUser(): Promise<string> {
  const { isAuthConfigured, currentSession } = await import("@/lib/auth/session");
  if (isAuthConfigured()) {
    const session = await currentSession().catch(() => null);
    if (!session) return UNKNOWN_USER;
    return session.displayName || session.email || UNKNOWN_USER;
  }
  try {
    const { cookies } = await import("next/headers");
    const name = decodeURIComponent((await cookies()).get(USER_COOKIE)?.value ?? "");
    return isValidUserName(name) ? name : UNKNOWN_USER;
  } catch {
    return UNKNOWN_USER;
  }
}
