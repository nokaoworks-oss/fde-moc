import { promises as fs } from "fs";
import { tenantsRoot } from "@/lib/storage/paths";
import { isValidTenantId } from "./id";

export async function knownTenants(): Promise<string[]> {
  const entries = await fs.readdir(tenantsRoot(), { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && isValidTenantId(e.name))
    .map((e) => e.name)
    .sort();
}
