import { getControlConnection } from "@/lib/ontology/store";
import { z } from "zod";
import { condition } from "@/lib/ontology/schema";
import type { Condition } from "@/lib/ontology/filter";
import { isGrantable, type Grant, type Group, type Scope, type Subject } from "./scope";
import { mergeMemberships } from "./idp";

/** 保存されている行の条件。読むときも検証する ―― 手で入れた行を素通りさせない。 */
const scopeRows = z.record(z.string(), z.array(condition));
import type { Capability } from "./capabilities";

/**
 * 所属・業務・付与の置き場（DuckDB コントロール DB, server 専用）。
 *
 * **defs ではなく DB に置く。** defs は作業空間の人が画面から編集できるので、
 * ここを defs に移すと入る側が自分の範囲を広げられる（規約の唯一の例外）。
 * 名簿（`store.ts`）と同じ置き場・同じ理由。
 *
 * 書けるのは `admin:members` を持つ人だけ ―― 関門は API 側（`api-gate.ts`）にある。
 * ここは出し入れだけを受け持つ。
 */

type Row = Record<string, unknown>;

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists access_groups (
       id varchar primary key, label varchar
     )`,
  );
  // IdP での呼ばれ方。あとから足した列なので alter（作り直すと所属が消える）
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
  // 行の条件はあとから足した列。既にある表にも入るように alter で足す
  // （作り直すと、設定済みの業務が消える）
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

/** JSON の列を文字列の配列に戻す。壊れていたら空（権限が増える側に倒さない）。 */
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
  // 空白だけの値は落とす。残すと「IdP に任せている所属」と見なされ、
  // どの値にも当たらないので全員がその所属から外れる
  p.bindVarchar(3, JSON.stringify((g.idpKeys ?? []).map((k) => k.trim()).filter(Boolean)));
  await p.run();
}

/** 所属を消すと、その所属への付与と、所属の割り当ても消える（参照だけ残さない）。 */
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

/** 型ごとの行の条件。壊れていたら「条件なし」ではなく **その型を落とす**（広がる側に倒さない）。 */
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
  // 配っていない型に条件だけ残しても意味が無いので落とす
  const rows = Object.fromEntries(
    Object.entries(s.rows ?? {}).filter(([t, c2]) => s.objects.includes(t) && c2.length > 0),
  );
  p.bindVarchar(5, JSON.stringify(rows));
  p.bindVarchar(6, JSON.stringify(s.lineageViews ?? []));
  await p.run();
}

/**
 * 業務を消す。付与に残った id は `effectiveAccess` が無視するので、
 * 付与そのものは消さない（所属に配った画面の権限まで消えてしまう）。
 */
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
    // 保存時に弾いているが、読むときにも通さない。手で入れた行・古い行が
    // 素通りすると、弾いているつもりの穴になる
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

/** その人が属する所属の id。 */
export async function groupsOf(userId: string): Promise<string[]> {
  const c = await ensure();
  const p = await c.prepare("select group_id from access_member_groups where user_id = $1");
  p.bindVarchar(1, userId);
  const r = await p.run();
  return ((await r.getRowObjects()) as Row[]).map((x) => String(x.group_id));
}

/** 全員ぶんの所属（アカウント管理の一覧で、1 人ずつ引かずに済むように）。 */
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

/**
 * IdP から届いたグループで所属を貼り替える（**任せている所属だけ**）。
 *
 * 手で付けた所属（`idpKeys` を書いていない所属）は残す ―― 応援職員のように
 * 人が足した所属が、本人の次のログインで黙って消えるのを防ぐ。
 * 読み替えと組み立ては `lib/accounts/idp.ts`（純関数）側にある。
 */
export async function applyIdpGroups(
  userId: string,
  fromIdp: readonly string[],
  managed: readonly string[],
): Promise<void> {
  const current = await groupsOf(userId);
  const next = mergeMemberships({ current, fromIdp, managed });
  // 変わっていなければ書かない（ログインのたびに消して入れ直さない）
  if (next.length === current.length && next.every((g) => current.includes(g))) return;
  await setMemberGroups(userId, next);
}

/** その人の所属を、渡された一覧で置き換える。 */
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
