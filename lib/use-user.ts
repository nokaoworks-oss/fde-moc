"use client";

import { useSyncExternalStore } from "react";

/**
 * 現在の利用者を cookie で保持する（変更履歴の「誰が」に使う）。
 * 本人確認ではない。認証を入れたら server 側 `lib/users/context.ts` を
 * セッション由来に差し替え、これは表示だけに退く。
 * cookie は外部ストアなので useSyncExternalStore で購読する。
 */
const COOKIE = "fdemoc_user";
const KNOWN = "fdemoc_known_users";
export const UNSET_USER = "未設定";

const listeners = new Set<() => void>();

export function readUserCookie(): string {
  if (typeof document === "undefined") return UNSET_USER;
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : UNSET_USER;
}

/** 選んだ利用者を記録する。過去に使った名前も覚えて次回から選べるようにする。 */
export function setUser(name: string): void {
  document.cookie = `${COOKIE}=${encodeURIComponent(name)}; path=/; max-age=31536000`;
  const next = [name, ...knownUsers().filter((k) => k !== name)].slice(0, 10);
  try {
    localStorage.setItem(KNOWN, JSON.stringify(next));
  } catch {
    /* 保存できなくても選択自体は効く */
  }
  listeners.forEach((l) => l());
}

export function knownUsers(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const v = localStorage.getItem(KNOWN);
    return v ? (JSON.parse(v) as string[]) : [];
  } catch {
    return [];
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** 現在の利用者を読む client hook（SSR は「未設定」）。 */
export function useCurrentUser(): string {
  return useSyncExternalStore(subscribe, readUserCookie, () => UNSET_USER);
}
