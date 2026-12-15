import { currentSession, isAuthConfigured, NotEntitledError } from "@/lib/auth/session";
import { listMembers, putMember, refreshIdentity } from "./store";
import { applyIdpGroups, groupsOf, listGrants, listGroups, listScopes } from "./access-store";
import { decideRole, needsIdentityRefresh, type Role } from "./roles";
import { idpManagedGroupIds, matchIdpGroups } from "./idp";
import { can, type Capability } from "./capabilities";
import {
  canOpen,
  canReadObject,
  effectiveAccess,
  rowGroupsFor,
  type Access,
} from "./scope";
import { loadRegistry } from "@/lib/defs/loader";
import {
  getObjects,
  getObjectsPage,
  countObjects,
  queryObjects,
  type StoredObject,
} from "@/lib/ontology/store";
import { indexObjects } from "@/lib/ontology/schema";
import { runChecks, type CheckHit } from "@/lib/checks/engine";
import { kindLookup, matchesGroups } from "@/lib/ontology/filter";
import { hasListQuery, type ListQuery } from "@/lib/ontology/list-query";
import { listCountSql, listRowsSql, objectSource } from "@/lib/ontology/list-sql";
import {
  columnStats,
  columnValues,
  type ColumnStats,
  type ColumnValues,
} from "@/lib/ontology/list-stats";

export function serviceAdmins(): string[] {
  return (process.env.FDEMOC_SERVICE_ADMINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function currentRole(): Promise<Role> {
  const authConfigured = isAuthConfigured();
  const session = authConfigured ? await currentSession() : null;
  const members = authConfigured ? await listMembers() : [];
  const decision = decideRole({
    authConfigured,
    userId: session?.userId ?? null,
    email: session?.email,
    members,
    serviceAdmins: serviceAdmins(),
  });
  if (!session) return decision.role;

  if (decision.enroll) {
    await putMember({
      userId: session.userId,
      email: session.email,
      displayName: session.displayName,
      role: decision.role,
    });
  }

  const known = members.find((m) => m.userId === session.userId);
  const stale = needsIdentityRefresh({
    member: known,
    email: session.email,
    displayName: session.displayName,
    idpGroups: session.idpGroups,
    nowMs: Date.now(),
  });
  if (decision.enroll || stale) {
    await refreshIdentity({
      userId: session.userId,
      email: session.email,
      displayName: session.displayName,
      idpGroups: session.idpGroups,
    });
    if (session.idpGroups !== null) {
      const groups = await listGroups();
      const { groupIds } = matchIdpGroups(session.idpGroups, groups);
      await applyIdpGroups(session.userId, groupIds, idpManagedGroupIds(groups));
    }
  }
  return decision.role;
}

export async function requireCapability(cap: Capability): Promise<Role> {
  const role = await currentRole();
  if (!can(role, cap)) {
    throw new NotEntitledError("この操作には管理者の権限が必要です");
  }
  return role;
}

export async function currentAccess(): Promise<Access> {
  const role = await currentRole();
  if (role === "admin" || !isAuthConfigured())
    return effectiveAccess({ role: "admin", userId: null, groupIds: [], grants: [], scopes: [] });
  const session = await currentSession();
  const userId = session?.userId ?? null;
  const [groupIds, grants, scopes] = await Promise.all([
    userId ? groupsOf(userId) : Promise.resolve([]),
    listGrants(),
    listScopes(),
  ]);
  return effectiveAccess({ role, userId, groupIds, grants, scopes });
}

export async function requireObject(type: string): Promise<Access> {
  const access = await currentAccess();
  if (!canReadObject(access, type))
    throw new NotEntitledError(`「${type}」を参照する権限がありません`);
  return access;
}

export async function visibleRows<T extends { attrs: Record<string, unknown> }>(
  type: string,
  items: readonly T[],
  access?: Access,
): Promise<T[]> {
  const a = access ?? (await currentAccess());
  const groups = rowGroupsFor(a, type);
  if (!groups) return [...items];
  const def = indexObjects((await loadRegistry()).objects)[type];
  const kindOf = kindLookup(def?.attributes ?? []);
  return items.filter((i) => matchesGroups(i.attrs, groups, kindOf));
}

export async function visibleRowsPage(
  type: string,
  limit: number,
  access?: Access,
): Promise<{ rows: StoredObject[]; total: number }> {
  const a = access ?? (await currentAccess());
  if (!rowGroupsFor(a, type)) {
    const [rows, total] = await Promise.all([getObjectsPage(type, limit), countObjects(type)]);
    return { rows, total };
  }
  const all = await visibleRows(type, await getObjects(type), a);
  return { rows: all.slice(0, limit), total: all.length };
}

export async function visibleList(
  type: string,
  query: ListQuery,
  limit: number,
  access?: Access,
): Promise<{ rows: StoredObject[]; total: number; matched: number }> {
  const a = access ?? (await currentAccess());
  if (!hasListQuery(query)) {
    const { rows, total } = await visibleRowsPage(type, limit, a);
    return { rows, total, matched: total };
  }
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return { rows: [], total: 0, matched: 0 };
  const required = rowGroupsFor(a, type) ?? undefined;
  const one = async (f: { sql: string; params: string[] }) =>
    Number((await queryObjects(f.sql, f.params))[0]?.v ?? 0);
  const src = objectSource(type, def);
  const rf = listRowsSql(src, query, required, limit);
  const [raw, total, matched] = await Promise.all([
    queryObjects(rf.sql, rf.params),
    one(listCountSql(src, [], required)),
    one(listCountSql(src, query.filters, required)),
  ]);
  const rows = raw.map((r) => ({
    id: String(r.id),
    attrs: JSON.parse(String(r.attrs)) as Record<string, unknown>,
  }));
  return { rows, total, matched };
}

export async function visibleStats(
  type: string,
  attribute: string,
  query: ListQuery,
  access?: Access,
): Promise<ColumnStats | null> {
  const a = access ?? (await currentAccess());
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return null;
  const required = rowGroupsFor(a, type) ?? undefined;
  return columnStats(
    (f) => queryObjects(f.sql, f.params),
    objectSource(type, def),
    attribute,
    query.filters,
    required,
  );
}

export async function visibleColumnValues(
  type: string,
  attribute: string,
  query: ListQuery,
  search: string,
  access?: Access,
): Promise<ColumnValues | null> {
  const a = access ?? (await currentAccess());
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return null;
  const required = rowGroupsFor(a, type) ?? undefined;
  return columnValues(
    (f) => queryObjects(f.sql, f.params),
    objectSource(type, def),
    attribute,
    query.filters,
    search,
    required,
  );
}

export async function visibleCheckHits(access?: Access): Promise<CheckHit[]> {
  const a = access ?? (await currentAccess());
  return runChecks(await loadRegistry(), {
    readable: (type) => canReadObject(a, type),
    rows: (type, objs) => visibleRows(type, objs, a),
  });
}

export async function filterReadable<T extends { type: string; attrs: Record<string, unknown> }>(
  items: readonly T[],
): Promise<T[]> {
  const access = await currentAccess();
  if (access.objects === "all") return [...items];
  const kept = items.filter((i) => canReadObject(access, i.type));
  const byType = new Map<string, T[]>();
  for (const i of kept) (byType.get(i.type) ?? (byType.set(i.type, []), byType.get(i.type)!)).push(i);
  const out: T[] = [];
  for (const [type, list] of byType) out.push(...(await visibleRows(type, list, access)));
  const keep = new Set(out);
  return kept.filter((i) => keep.has(i));
}

export async function currentCan(cap: Capability): Promise<boolean> {
  return canOpen(await currentAccess(), cap);
}
