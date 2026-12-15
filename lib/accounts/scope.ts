import type { Condition } from "@/lib/ontology/filter";
import type { Role } from "./roles";
import { capabilitiesOf, type Capability } from "./capabilities";

export type Group = { id: string; label: string; idpKeys?: string[] };

export type Scope = {
  id: string;
  label: string;
  objects: string[];
  dashboards: string[];
  lineageViews?: string[];
  rows?: Record<string, Condition[]>;
};

export type Subject = { kind: "group"; id: string } | { kind: "user"; id: string };

export type Grant = {
  subject: Subject;
  capabilities: Capability[];
  scopes: string[];
};

export const GRANTABLE: Capability[] = [
  "ontology:read",
  "ontology:edit",
  "data:enter",
  "analysis",
  "issues",
  "data:raw",
  "ops",
];

export function isGrantable(cap: Capability): boolean {
  return GRANTABLE.includes(cap);
}

export type Access = {
  role: Role;
  capabilities: readonly Capability[];
  objects: "all" | readonly string[];
  dashboards: "all" | readonly string[];
  lineageViews: "all" | readonly string[];
  rows: ReadonlyMap<string, readonly (readonly Condition[])[]>;
};

export type AccessInput = {
  role: Role;
  userId: string | null;
  groupIds: readonly string[];
  grants: readonly Grant[];
  scopes: readonly Scope[];
};

const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

export function effectiveAccess(input: AccessInput): Access {
  if (input.role === "admin")
    return {
      role: "admin",
      capabilities: capabilitiesOf("admin"),
      objects: "all",
      dashboards: "all",
      lineageViews: "all",
      rows: new Map(),
    };

  const mine = input.grants.filter(
    (g) =>
      (g.subject.kind === "group" && input.groupIds.includes(g.subject.id)) ||
      (g.subject.kind === "user" && input.userId !== null && g.subject.id === input.userId),
  );

  const capabilities = uniq(mine.flatMap((g) => g.capabilities)).filter((c): c is Capability =>
    isGrantable(c as Capability),
  );

  const byId = new Map(input.scopes.map((s) => [s.id, s]));
  const used = uniq(mine.flatMap((g) => g.scopes))
    .map((id) => byId.get(id))
    .filter((s): s is Scope => s !== undefined);

  const rows = new Map<string, Condition[][]>();
  const unrestricted = new Set<string>();
  for (const sc of used)
    for (const t of sc.objects) {
      const conds = sc.rows?.[t];
      if (!conds || conds.length === 0) unrestricted.add(t);
      else (rows.get(t) ?? (rows.set(t, []), rows.get(t)!)).push(conds);
    }
  for (const t of unrestricted) rows.delete(t);

  return {
    role: "member",
    capabilities,
    objects: uniq(used.flatMap((s) => s.objects)),
    dashboards: uniq(used.flatMap((s) => s.dashboards)),
    lineageViews: uniq(used.flatMap((s) => s.lineageViews ?? [])),
    rows,
  };
}

export function canOpen(access: Access, cap: Capability): boolean {
  return access.capabilities.includes(cap);
}

export function canReadObject(access: Access, type: string): boolean {
  return access.objects === "all" || access.objects.includes(type);
}

export function rowGroupsFor(
  access: Access,
  type: string,
): readonly (readonly Condition[])[] | null {
  return access.rows.get(type) ?? null;
}

export function canOpenDashboard(access: Access, id: string): boolean {
  return access.dashboards === "all" || access.dashboards.includes(id);
}

export function canOpenLineageView(access: Access, id: string): boolean {
  return access.lineageViews === "all" || access.lineageViews.includes(id);
}

export function danglingScopeRefs(
  scopes: readonly Scope[],
  knownObjects: readonly string[],
  knownDashboards: readonly string[],
  knownLineageViews: readonly string[] = [],
): { scope: string; kind: "object" | "dashboard" | "lineage"; ref: string }[] {
  const objs = new Set(knownObjects);
  const dashes = new Set(knownDashboards);
  const lins = new Set(knownLineageViews);
  const out: { scope: string; kind: "object" | "dashboard" | "lineage"; ref: string }[] = [];
  for (const s of scopes) {
    for (const o of s.objects) if (!objs.has(o)) out.push({ scope: s.id, kind: "object", ref: o });
    for (const d of s.dashboards)
      if (!dashes.has(d)) out.push({ scope: s.id, kind: "dashboard", ref: d });
    for (const l of s.lineageViews ?? [])
      if (!lins.has(l)) out.push({ scope: s.id, kind: "lineage", ref: l });
  }
  return out;
}

export function unassignedObjects(
  scopes: readonly Scope[],
  knownObjects: readonly string[],
): string[] {
  const used = new Set(scopes.flatMap((s) => s.objects));
  return knownObjects.filter((o) => !used.has(o));
}

export function dashboardLeaks(
  scopes: readonly Scope[],
  dashboardObjects: ReadonlyMap<string, readonly string[]>,
): { scope: string; dashboard: string; objects: string[] }[] {
  const out: { scope: string; dashboard: string; objects: string[] }[] = [];
  for (const s of scopes) {
    const granted = new Set(s.objects);
    for (const d of s.dashboards) {
      const leaked = uniq([...(dashboardObjects.get(d) ?? [])]).filter((o) => !granted.has(o));
      if (leaked.length) out.push({ scope: s.id, dashboard: d, objects: leaked });
    }
  }
  return out;
}

export function publicAccess(dashboardId: string): Access {
  return {
    role: "member",
    capabilities: [],
    objects: "all",
    dashboards: [dashboardId],
    lineageViews: [],
    rows: new Map(),
  };
}
