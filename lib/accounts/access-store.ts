import { getControlConnection } from "@/lib/ontology/store";
import { z } from "zod";
import { condition } from "@/lib/ontology/schema";
import type { Condition } from "@/lib/ontology/filter";
import { isGrantable, type Grant, type Group, type Scope, type Subject } from "./scope";
import { mergeMemberships } from "./idp";

const scopeRows = z.record(z.string(), z.array(condition));
import type { Capability } from "./capabilities";

type Row = Record<string, unknown>;

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists access_groups (
       id varchar primary key, label varchar
     )`,
  );
  await c.run("alter table access_groups add column if not exists idp_keys varchar");
  await c.run(
    `create table if not exists access_member_groups (
       user_id varchar, group_id varchar, primary key (user_id, group_id)
     )`,
  );
  await c.run(
    `create table if not exists access_scopes (
       id varchar primary key, label varchar, objects varchar, dashboards varchar
     )`,
  );
  await c.run("alter table access_scopes add column if not exists rows varchar");
  await c.run("alter table access_scopes add column if not exists lineage_views varchar");
  await c.run(
    `create table if not exists access_grants (
       subject_kind varchar, subject_id varchar, capabilities varchar, scopes varchar,
       primary key (subject_kind, subject_id)
     )`,
  );
  return c;
}

function strings(v: unknown): string[] {
  try {
    const parsed: unknown = JSON.parse(String(v ?? "[]"));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

export async function listGroups(): Promise<Group[]> {
  const c = await ensure();
  const r = await c.run("select * from access_groups order by label");
  return ((await r.getRowObjects()) as Row[]).map((x) => ({
    id: String(x.id),
    label: String(x.label ?? ""),
    idpKeys: strings(x.idp_keys),
  }));
}

export async function putGroup(g: Group): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(
    `insert into access_groups (id, label, idp_keys) values ($1,$2,$3)
       on conflict (id) do update set label = excluded.label, idp_keys = excluded.idp_keys`,
  );
  p.bindVarchar(1, g.id);
  p.bindVarchar(2, g.label);
  p.bindVarchar(3, JSON.stringify((g.idpKeys ?? []).map((k) => k.trim()).filter(Boolean)));
  await p.run();
}

export async function removeGroup(id: string): Promise<void> {
  const c = await ensure();
  for (const sql of [
    "delete from access_groups where id = $1",
    "delete from access_member_groups where group_id = $1",
    "delete from access_grants where subject_kind = 'group' and subject_id = $1",
  ]) {
    const p = await c.prepare(sql);
    p.bindVarchar(1, id);
    await p.run();
  }
}

function rowMap(v: unknown): Record<string, Condition[]> | undefined {
  if (v === null || v === undefined || String(v) === "") return undefined;
  const parsed = scopeRows.safeParse(JSON.parse(String(v)));
  return parsed.success ? parsed.data : undefined;
}

export async function listScopes(): Promise<Scope[]> {
  const c = await ensure();
  const r = await c.run("select * from access_scopes order by label");
  return ((await r.getRowObjects()) as Row[]).map((x) => ({
    id: String(x.id),
    label: String(x.label ?? ""),
    objects: strings(x.objects),
    dashboards: strings(x.dashboards),
    lineageViews: strings(x.lineage_views),
    rows: rowMap(x.rows),
  }));
}

export async function putScope(s: Scope): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(
    `insert into access_scopes values ($1,$2,$3,$4,$5,$6)
       on conflict (id) do update set label = excluded.label,
         objects = excluded.objects, dashboards = excluded.dashboards,
         rows = excluded.rows, lineage_views = excluded.lineage_views`,
  );
  p.bindVarchar(1, s.id);
  p.bindVarchar(2, s.label);
  p.bindVarchar(3, JSON.stringify(s.objects));
  p.bindVarchar(4, JSON.stringify(s.dashboards));
  const rows = Object.fromEntries(
    Object.entries(s.rows ?? {}).filter(([t, c2]) => s.objects.includes(t) && c2.length > 0),
  );
  p.bindVarchar(5, JSON.stringify(rows));
  p.bindVarchar(6, JSON.stringify(s.lineageViews ?? []));
  await p.run();
}

export async function removeScope(id: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare("delete from access_scopes where id = $1");
  p.bindVarchar(1, id);
  await p.run();
}

export async function listGrants(): Promise<Grant[]> {
  const c = await ensure();
  const r = await c.run("select * from access_grants");
  return ((await r.getRowObjects()) as Row[]).map((x) => ({
    subject: {
      kind: x.subject_kind === "user" ? "user" : "group",
      id: String(x.subject_id),
    } as Subject,
    capabilities: strings(x.capabilities).filter((c2): c2 is Capability =>
      isGrantable(c2 as Capability),
    ),
    scopes: strings(x.scopes),
  }));
}

export async function putGrant(g: Grant): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(
    `insert into access_grants values ($1,$2,$3,$4)
       on conflict (subject_kind, subject_id) do update set
         capabilities = excluded.capabilities, scopes = excluded.scopes`,
  );
  p.bindVarchar(1, g.subject.kind);
  p.bindVarchar(2, g.subject.id);
  p.bindVarchar(3, JSON.stringify(g.capabilities.filter(isGrantable)));
  p.bindVarchar(4, JSON.stringify(g.scopes));
  await p.run();
}

export async function removeGrant(subject: Subject): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(
    "delete from access_grants where subject_kind = $1 and subject_id = $2",
  );
  p.bindVarchar(1, subject.kind);
  p.bindVarchar(2, subject.id);
  await p.run();
}

export async function groupsOf(userId: string): Promise<string[]> {
  const c = await ensure();
  const p = await c.prepare("select group_id from access_member_groups where user_id = $1");
  p.bindVarchar(1, userId);
  const r = await p.run();
  return ((await r.getRowObjects()) as Row[]).map((x) => String(x.group_id));
}

export async function allMemberGroups(): Promise<Record<string, string[]>> {
  const c = await ensure();
  const r = await c.run("select * from access_member_groups");
  const out: Record<string, string[]> = {};
  for (const x of (await r.getRowObjects()) as Row[]) {
    const u = String(x.user_id);
    (out[u] ??= []).push(String(x.group_id));
  }
  return out;
}

export async function applyIdpGroups(
  userId: string,
  fromIdp: readonly string[],
  managed: readonly string[],
): Promise<void> {
  const current = await groupsOf(userId);
  const next = mergeMemberships({ current, fromIdp, managed });
  if (next.length === current.length && next.every((g) => current.includes(g))) return;
  await setMemberGroups(userId, next);
}

export async function setMemberGroups(userId: string, groupIds: string[]): Promise<void> {
  const c = await ensure();
  const del = await c.prepare("delete from access_member_groups where user_id = $1");
  del.bindVarchar(1, userId);
  await del.run();
  for (const g of [...new Set(groupIds)]) {
    const p = await c.prepare("insert into access_member_groups values ($1,$2)");
    p.bindVarchar(1, userId);
    p.bindVarchar(2, g);
    await p.run();
  }
}
