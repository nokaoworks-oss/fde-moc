import { getConnection } from "@/lib/ontology/store";
import { currentUser } from "@/lib/users/context";
import { revisionOf } from "@/lib/datasets/revision";
import type { CheckDef, ConditionDef } from "@/lib/ontology/schema";

export type CheckAck = {
  checkId: string;
  objectType: string;
  objectId: string;
  fingerprint: string;
  actor: string;
  at: string;
  note: string;
};

async function ensure() {
  const c = await getConnection();
  await c.run(
    `create table if not exists check_acks (
       check_id varchar, object_type varchar, object_id varchar,
       fingerprint varchar, actor varchar, acked_at varchar, note varchar,
       primary key (check_id, object_id)
     )`,
  );
  return c;
}

export function watchedAttributes(when: ConditionDef[]): string[] {
  const names = new Set<string>();
  for (const w of when) {
    names.add(w.attribute);
    if (w.valueAttribute) names.add(w.valueAttribute);
  }
  return [...names].sort();
}

export function fingerprintOf(def: CheckDef, attrs: Record<string, unknown>): string {
  return revisionOf([attrs], watchedAttributes(def.when));
}

export async function acksFor(checkId: string): Promise<Map<string, CheckAck>> {
  const c = await ensure();
  const p = await c.prepare(`select * from check_acks where check_id = $1`);
  p.bindVarchar(1, checkId);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return new Map(
    rows.map((x) => [
      String(x.object_id ?? ""),
      {
        checkId: String(x.check_id ?? ""),
        objectType: String(x.object_type ?? ""),
        objectId: String(x.object_id ?? ""),
        fingerprint: String(x.fingerprint ?? ""),
        actor: String(x.actor ?? ""),
        at: String(x.acked_at ?? ""),
        note: String(x.note ?? ""),
      },
    ]),
  );
}

export async function ack(
  def: CheckDef,
  objectId: string,
  attrs: Record<string, unknown>,
  note: string,
): Promise<CheckAck> {
  const c = await ensure();
  const entry: CheckAck = {
    checkId: def.id,
    objectType: def.object,
    objectId,
    fingerprint: fingerprintOf(def, attrs),
    actor: await currentUser(),
    at: new Date().toISOString(),
    note: note.trim(),
  };
  const p = await c.prepare(
    `insert into check_acks values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (check_id, object_id) do update set
       fingerprint = excluded.fingerprint, actor = excluded.actor,
       acked_at = excluded.acked_at, note = excluded.note`,
  );
  p.bindVarchar(1, entry.checkId);
  p.bindVarchar(2, entry.objectType);
  p.bindVarchar(3, entry.objectId);
  p.bindVarchar(4, entry.fingerprint);
  p.bindVarchar(5, entry.actor);
  p.bindVarchar(6, entry.at);
  p.bindVarchar(7, entry.note);
  await p.run();
  return entry;
}

export async function unack(checkId: string, objectId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(`delete from check_acks where check_id = $1 and object_id = $2`);
  p.bindVarchar(1, checkId);
  p.bindVarchar(2, objectId);
  await p.run();
}

export async function unackAll(checkId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(`delete from check_acks where check_id = $1`);
  p.bindVarchar(1, checkId);
  await p.run();
}
