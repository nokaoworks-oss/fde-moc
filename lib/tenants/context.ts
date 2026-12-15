import { AsyncLocalStorage } from "node:async_hooks";
import { isAuthConfigured, requireSession } from "@/lib/auth/session";
import { LOCAL_TENANT } from "./id";

export { LOCAL_TENANT, isValidTenantId } from "./id";

const als = new AsyncLocalStorage<string>();

export function runWithTenant<T>(tenant: string, fn: () => T): T {
  return als.run(tenant, fn);
}

export async function currentTenant(): Promise<string> {
  const explicit = als.getStore();
  if (explicit) return explicit;
  if (!isAuthConfigured()) return LOCAL_TENANT;
  if (!(await inRequestScope())) return LOCAL_TENANT;
  return (await requireSession()).tenantId;
}

async function inRequestScope(): Promise<boolean> {
  try {
    const { cookies } = await import("next/headers");
    await cookies();
    return true;
  } catch {
    return false;
  }
}
