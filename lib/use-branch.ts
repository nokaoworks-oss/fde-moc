"use client";

import { useSyncExternalStore } from "react";

/**
 * 現在のブランチ（全アプリ横断の作業空間）を cookie で保持する。
 * 同じブランチ名なら全画面で同一空間として扱う（Global Branching の「同一空間」）。
 * cookie は外部ストアなので useSyncExternalStore で購読する（SSR は "main"）。
 */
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

/**
 * ブランチを切り替える。ブランチは定義(defs)と実データ(DuckDB)の両方を切り替えるため、
 * 画面全体を読み込み直す（クライアントが取得済みの一覧を前のブランチのまま残さない）。
 */
export function switchBranch(name: string): void {
  writeBranchCookie(name);
  window.location.reload();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** 現在ブランチを読む client hook（cookie 由来・書込で即時反映）。 */
export function useCurrentBranch(): string {
  return useSyncExternalStore(subscribe, readBranchCookie, () => "main");
}
