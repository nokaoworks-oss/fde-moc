"use client";

import { useSyncExternalStore } from "react";

const COOKIE = "fdemoc_branch";
const listeners = new Set<() => void>();

export function readBranchCookie(): string {
  if (typeof document === "undefined") return "main";
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "main";
}

export function writeBranchCookie(name: string): void {
  document.cookie = `${COOKIE}=${encodeURIComponent(name)}; path=/; max-age=31536000`;
  listeners.forEach((l) => l());
}

export function switchBranch(name: string): void {
  writeBranchCookie(name);
  window.location.reload();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useCurrentBranch(): string {
  return useSyncExternalStore(subscribe, readBranchCookie, () => "main");
}
