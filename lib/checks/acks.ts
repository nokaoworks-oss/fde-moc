import { getConnection } from "@/lib/ontology/store";
import { currentUser } from "@/lib/users/context";
import { revisionOf } from "@/lib/datasets/revision";
import type { CheckDef, ConditionDef } from "@/lib/ontology/schema";

/**
 * 検証の警告を「確認しました」と記録する（server専用）。
 *
 * 検証は見つけても自動では直さない。だが直さないと決めた警告が出続けると、
 * やがて誰も読まなくなる ―― 消せない警告は、無い警告と同じになる。
 * だから「見て、直さないと判断した」を残せるようにする。
 *
 * **判断した中身に結びつける。** ルールが見ている属性の値が変わったら確認は失効し、
 * 警告はまた出る。そうしないと「確認済み」が、あとから入った誤りを隠す蓋になる。
 * （警告を消すのではなく、判断を記録する ―― 判断は人に残す、という原則の側にある）
 */

export type CheckAck = {
  checkId: string;
  objectType: string;
  objectId: string;
  /** 確認したときの値。今の値と違えば失効する。 */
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

/** ルールが見ている属性名（比較先の属性も含む）。 */
export function watchedAttributes(when: ConditionDef[]): string[] {
  const names = new Set<string>();
  for (const w of when) {
    names.add(w.attribute);
    if (w.valueAttribute) names.add(w.valueAttribute);
  }
  return [...names].sort();
}

/**
 * 「この値を見て確認した」を表す印。
 * 行の印（lib/datasets/revision）と同じ関数を使う ―― 別実装にすると噛み合わなくなる。
 */
export function fingerprintOf(def: CheckDef, attrs: Record<string, unknown>): string {
  return revisionOf([attrs], watchedAttributes(def.when));
}

/** 指定ルールの確認済み一覧（object_id → 確認）。 */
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

/** 確認したことを記録する（同じ対象を再確認すれば上書き）。 */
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

/** 確認を取り消す（また警告として出る）。 */
export async function unack(checkId: string, objectId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(`delete from check_acks where check_id = $1 and object_id = $2`);
  p.bindVarchar(1, checkId);
  p.bindVarchar(2, objectId);
  await p.run();
}

/** ルールが消えたら、その確認も残さない（孤児を作らない）。 */
export async function unackAll(checkId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(`delete from check_acks where check_id = $1`);
  p.bindVarchar(1, checkId);
  await p.run();
}
