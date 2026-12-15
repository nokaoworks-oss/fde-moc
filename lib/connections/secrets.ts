import type { ConnectorHeader } from "@/lib/ontology/schema";
import { currentTenant } from "@/lib/tenants/context";
import { LOCAL_TENANT } from "@/lib/tenants/id";

export type SecretLookup = (name: string) => Promise<string | undefined>;

export async function resolveHeaders(
  headers: ConnectorHeader[],
  lookup: SecretLookup = async (name) => process.env[name],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const h of headers) {
    if (!h.valueFrom) {
      out[h.key] = h.value;
      continue;
    }
    const v = await lookup(h.valueFrom);
    if (v === undefined || v === "") {
      missing.push(h.valueFrom);
      continue;
    }
    out[h.key] = v;
  }
  if (missing.length > 0) {
    throw new Error(
      `環境変数が設定されていません: ${missing.join(", ")} ―― 値を設定するまで接続しません`,
    );
  }
  return out;
}

const SECRETISH = /^(authorization|x-api-key|api-key|x-auth-token|cookie|proxy-authorization)$/i;

export function literalSecretHeaders(headers: ConnectorHeader[]): string[] {
  return headers.filter((h) => !h.valueFrom && h.value !== "" && SECRETISH.test(h.key)).map((h) => h.key);
}

export async function secretLookup(): Promise<SecretLookup> {
  const tenant = await currentTenant();
  if (tenant === LOCAL_TENANT) return async (name) => process.env[name];
  const prefix = `FDEMOC_TENANT_${tenant}__`;
  return async (name) => process.env[`${prefix}${name}`];
}

export async function resolveHeadersForTenant(
  headers: ConnectorHeader[],
): Promise<Record<string, string>> {
  return resolveHeaders(headers, await secretLookup());
}
