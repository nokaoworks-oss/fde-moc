import { AsyncLocalStorage } from "node:async_hooks";

/**
 * 現在ブランチ（全アプリ横断の作業空間）の解決。server 専用の共通部品。
 *
 * ブランチ分離は「定義(defs)」と「実データ(DuckDB)」の二面で行うが、
 * どちらの切替もこの 1 箇所だけを見る。呼び出し側にブランチ引数を配らないことで、
 * 既存のストア・エンジン群を無改修のままブランチ対応にする。
 *
 * 解決順: runWithBranch の明示指定 → リクエストの cookie → "main"。
 */

export const DEFAULT_BRANCH = "main";
export const BRANCH_COOKIE = "fdemoc_branch";

/** ブランチ名として許す文字。ファイル名・git ref の双方で安全な範囲に限る。 */
const VALID = /^[A-Za-z0-9ぁ-んァ-ヶ一-龠_.\-]+$/;

export function isValidBranchName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 100 &&
    !name.includes("..") &&
    VALID.test(name)
  );
}

const als = new AsyncLocalStorage<string>();

/** ブランチを明示して実行する（テスト・リクエストスコープ外のバッチ用）。 */
export function runWithBranch<T>(branch: string, fn: () => T): T {
  return als.run(branch, fn);
}

/** 現在ブランチ。不正・未設定・リクエスト外はすべて main に倒す。 */
export async function currentBranch(): Promise<string> {
  const explicit = als.getStore();
  if (explicit) return explicit;
  try {
    const { cookies } = await import("next/headers");
    const name = decodeURIComponent((await cookies()).get(BRANCH_COOKIE)?.value ?? "");
    return isValidBranchName(name) ? name : DEFAULT_BRANCH;
  } catch {
    // リクエストスコープ外（テスト・ビルド時）は main
    return DEFAULT_BRANCH;
  }
}
