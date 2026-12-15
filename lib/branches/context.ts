import { AsyncLocalStorage } from "node:async_hooks";

export const DEFAULT_BRANCH = "main";
export const BRANCH_COOKIE = "fdemoc_branch";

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

export function runWithBranch<T>(branch: string, fn: () => T): T {
  return als.run(branch, fn);
}

export async function currentBranch(): Promise<string> {
  const explicit = als.getStore();
  if (explicit) return explicit;
  try {
    const { cookies } = await import("next/headers");
    const name = decodeURIComponent((await cookies()).get(BRANCH_COOKIE)?.value ?? "");
    return isValidBranchName(name) ? name : DEFAULT_BRANCH;
  } catch {
    return DEFAULT_BRANCH;
  }
}
