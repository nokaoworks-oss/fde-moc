import path from "path";
import os from "os";
import { currentTenant } from "@/lib/tenants/context";
import { LOCAL_TENANT } from "@/lib/tenants/id";

function baseRoot(): string {
  const env = process.env.FDEMOC_DATA_DIR;
  if (env) return path.resolve(env);
  const base =
    process.platform === "win32"
      ? (process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"))
      : (process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"));
  return path.join(base, "fdemoc");
}

export const tenantsRoot = () => path.join(baseRoot(), "tenants");

export function dataRootFor(tenant: string): string {
  return tenant === LOCAL_TENANT
    ? baseRoot()
    : path.join(baseRoot(), "tenants", tenant);
}

export async function dataRoot(): Promise<string> {
  return dataRootFor(await currentTenant());
}

export function publishDirFor(tenant: string): string {
  return process.env.FDEMOC_PUBLIC_DIR ?? path.join(dataRootFor(tenant), "public");
}

export const dbDirFor = (tenant: string) => path.join(dataRootFor(tenant), "db");
export async function dbDir(): Promise<string> {
  return dbDirFor(await currentTenant());
}

export function defsRootFor(tenant: string): string {
  if (tenant !== LOCAL_TENANT) return path.join(dataRootFor(tenant), "defs");
  const env = process.env.FDEMOC_DEFS_DIR;
  return env ? path.resolve(env) : path.join(process.cwd(), "defs");
}
export async function defsRoot(): Promise<string> {
  return defsRootFor(await currentTenant());
}

export const defsGitRootFor = (tenant: string) =>
  path.join(dataRootFor(tenant), "defs-git");
export async function defsGitRoot(): Promise<string> {
  return defsGitRootFor(await currentTenant());
}

export const snapshotRootFor = (tenant: string) =>
  path.join(dataRootFor(tenant), "snapshots");
export async function snapshotRoot(): Promise<string> {
  return snapshotRootFor(await currentTenant());
}

export const CONTROL_DB = "control.duckdb";

export function branchDbFile(branch: string): string {
  return `data-${encodeURIComponent(branch)}.duckdb`;
}

export const isControlDb = (name: string) => name === CONTROL_DB;

export const isDbFile = (name: string) => name.endsWith(".duckdb");

export const isDbOrWalFile = (name: string) =>
  name.endsWith(".duckdb") || name.endsWith(".duckdb.wal");
