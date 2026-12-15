"use client";

import { useSyncExternalStore } from "react";

const COOKIE = "fdemoc_user";
const KNOWN = "fdemoc_known_users";
export const UNSET_USER = "未設定";

const listeners = new Set<() => void>();

export function readUserCookie(): string {
  if (typeof document === "undefined") return UNSET_USER;
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : UNSET_USER;
}

export function setUser(name: string): void {
  document.cookie = `${COOKIE}=${encodeURIComponent(name)}; path=/; max-age=31536000`;
  const next = [name, ...knownUsers().filter((k) => k !== name)].slice(0, 10);
  try {
    localStorage.setItem(KNOWN, JSON.stringify(next));
  } catch {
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

export function useCurrentUser(): string {
  return useSyncExternalStore(subscribe, readUserCookie, () => UNSET_USER);
}
