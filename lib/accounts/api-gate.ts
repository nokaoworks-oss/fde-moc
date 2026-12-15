import type { Capability } from "./capabilities";

type Entry = {
  prefix: string;
  read: Capability | "any";
  write: Capability | "any";
};

function e(prefix: string, read: Capability | "any", write?: Capability | "any"): Entry {
  return { prefix, read, write: write ?? read };
}

const TABLE: Entry[] = [
  e("/api/accounts", "any", "any"),
  e("/api/status", "any"),

  e("/api/access", "admin:members"),

  e("/api/registry", "ontology:read"),
  e("/api/objects", "ontology:read", "ontology:edit"),
  e("/api/object", "ontology:read", "ontology:edit"),
  e("/api/files", "ontology:read", "data:enter"),
  e("/api/dashboard", "ontology:read", "ontology:edit"),
  e("/api/dashboard/records", "ontology:read", "data:enter"),
  e("/api/export", "ontology:read"),
  e("/api/search", "ontology:read"),
  e("/api/actions/run", "ontology:read"),
  e("/api/flows/run", "ontology:read"),
  e("/api/triggers/fire", "ontology:read"),
  e("/api/defs/print", "ontology:read", "ontology:edit"),

  e("/api/analysis", "analysis"),
  e("/api/issues", "issues"),

  e("/api/datasets", "data:raw"),
  e("/api/ingest", "data:raw"),
  e("/api/connections", "data:raw"),
  e("/api/pipelines", "data:raw"),
  e("/api/lineage", "data:raw"),
  e("/api/lineage/view", "ontology:read"),
  e("/api/ai", "data:raw"),
  e("/api/checks", "data:raw"),
  e("/api/checks/hits", "issues"),
  e("/api/checks/ack", "data:raw", "issues"),
  e("/api/materializations", "data:raw"),
  e("/api/history", "data:raw"),

  e("/api/defs", "ontology:edit"),

  e("/api/backups", "ops"),
  e("/api/branches", "ops"),
  e("/api/builds", "ops"),
  e("/api/ci", "ops"),
  e("/api/repository", "ops"),
  e("/api/schedules", "ops"),
  e("/api/health", "ops"),
];

const SORTED = [...TABLE].sort((a, b) => b.prefix.length - a.prefix.length);

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function capabilityFor(pathname: string, method: string): Capability | "any" | null {
  const hit = SORTED.find((x) => pathname === x.prefix || pathname.startsWith(`${x.prefix}/`));
  if (!hit) return null;
  return READ_METHODS.has(method.toUpperCase()) ? hit.read : hit.write;
}
