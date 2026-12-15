import { getControlConnection } from "@/lib/ontology/store";
import type { Member, Role } from "./roles";

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists members (
       user_id varchar primary key, email varchar,
       member_role varchar, added_at varchar
     )`,
  );
  for (const col of ["display_name", "last_seen_at", "idp_groups"])
    await c.run(`alter table members add column if not exists ${col} varchar`);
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

function parse(row: Record<string, unknown>): Member {
  return {
    userId: String(row.user_id),
    email: String(row.email ?? ""),
    displayName: String(row.display_name ?? ""),
    role: row.member_role === "admin" ? "admin" : "member",
    addedAt: String(row.added_at ?? ""),
    lastSeenAt: String(row.last_seen_at ?? ""),
    idpGroups: strings(row.idp_groups),
  };
}

export async function listMembers(): Promise<Member[]> {
  const c = await ensure();
  const r = await c.run(
    "select * from members order by case member_role when 'admin' then 0 else 1 end, email",
  );
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parse);
}

export async function putMember(input: {
  userId: string;
  email: string;
  role: Role;
  displayName?: string;
}): Promise<Member> {
  const c = await ensure();
  const member: Member = {
    userId: input.userId,
    email: input.email,
    displayName: input.displayName ?? "",
    role: input.role,
    addedAt: new Date().toISOString(),
    lastSeenAt: "",
    idpGroups: [],
  };
  const p = await c.prepare(
    `insert into members (user_id, email, member_role, added_at, display_name)
       values ($1,$2,$3,$4,$5)
       on conflict (user_id) do update set email = excluded.email,
         member_role = excluded.member_role, display_name = excluded.display_name`,
  );
  p.bindVarchar(1, member.userId);
  p.bindVarchar(2, member.email);
  p.bindVarchar(3, member.role);
  p.bindVarchar(4, member.addedAt);
  p.bindVarchar(5, member.displayName);
  await p.run();
  return member;
}

export async function refreshIdentity(input: {
  userId: string;
  email: string;
  displayName: string;
  idpGroups: string[] | null;
}): Promise<void> {
  const c = await ensure();
  const sql =
    input.idpGroups === null
      ? `update members set email = $2, display_name = $3, last_seen_at = $4 where user_id = $1`
      : `update members set email = $2, display_name = $3, last_seen_at = $4, idp_groups = $5
           where user_id = $1`;
  const p = await c.prepare(sql);
  p.bindVarchar(1, input.userId);
  p.bindVarchar(2, input.email);
  p.bindVarchar(3, input.displayName);
  p.bindVarchar(4, new Date().toISOString());
  if (input.idpGroups !== null) p.bindVarchar(5, JSON.stringify(input.idpGroups));
  await p.run();
}

export async function removeMember(userId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare("delete from members where user_id = $1");
  p.bindVarchar(1, userId);
  await p.run();
}
