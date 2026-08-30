import { getConnection } from "@/lib/ontology/store";
import { currentUser } from "@/lib/users/context";
import { generateId } from "@/lib/utils";

/**
 * 取込元データの変更履歴（server専用）。
 *
 * 会計の帳簿は「あとから誰が何をどう直したか」を追えなければ信用されない。
 * ただし仕訳専用にはしない ―― 記録するのは「取込元データセットの行が
 * 追加・修正・削除された事実」という業務非依存の粒度。
 *
 * 行そのものは物理削除する（論理削除にすると既存パイプライン23本すべてが
 * 「生きている行だけ見る」ように書き換わる）。消えた中身はここに残す。
 *
 * ブランチ別のデータDBに入るので、ブランチを切ると履歴も分かれる。
 */

export type RowOp = "insert" | "update" | "delete";

export type RowChange = {
  id: string;
  datasetId: string;
  datasetName: string;
  key: string;
  op: RowOp;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string;
  actor: string;
  /** 同じ操作でまとめて変わった行をつなぐ（伝票1枚＝複数行など）。 */
  batch: string;
};

/** 記録したい 1 行ぶんの変更。 */
export type ChangeInput = {
  key: string;
  op: RowOp;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

async function ensure() {
  const c = await getConnection();
  await c.run(
    `create table if not exists row_history (
       id varchar primary key, dataset_id varchar, dataset_name varchar,
       key_value varchar, op varchar, before_json varchar, after_json varchar,
       changed_at varchar, actor varchar, batch varchar
     )`,
  );
  return c;
}

const json = (v: Record<string, unknown> | null | undefined) => (v ? JSON.stringify(v) : "");
const parse = (s: string): Record<string, unknown> | null => {
  if (!s) return null;
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
};

/**
 * 変更をまとめて記録する。1 回の呼び出し＝1 操作（同じ batch）。
 *
 * 履歴が残らないことは会計上の欠陥なので、失敗は握りつぶさず呼び出し側へ返す
 * （記録できないなら、その変更自体を通してはいけない）。
 */
export async function recordChanges(
  datasetId: string,
  datasetName: string,
  changes: ChangeInput[],
): Promise<string | null> {
  if (changes.length === 0) return null;
  const c = await ensure();
  const actor = await currentUser();
  const at = new Date().toISOString();
  const batch = generateId("chg", 8);
  const p = await c.prepare(
    `insert into row_history
       (id, dataset_id, dataset_name, key_value, op, before_json, after_json, changed_at, actor, batch)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  );
  for (const ch of changes) {
    p.bindVarchar(1, generateId("h", 10));
    p.bindVarchar(2, datasetId);
    p.bindVarchar(3, datasetName);
    p.bindVarchar(4, ch.key);
    p.bindVarchar(5, ch.op);
    p.bindVarchar(6, json(ch.before));
    p.bindVarchar(7, json(ch.after));
    p.bindVarchar(8, at);
    p.bindVarchar(9, actor);
    p.bindVarchar(10, batch);
    await p.run();
  }
  return batch;
}

/** 履歴の取得。データセット・主キー・自由語で絞れる（新しい順）。 */
export async function listChanges(opts: {
  datasetId?: string;
  key?: string;
  limit?: number;
} = {}): Promise<RowChange[]> {
  const c = await ensure();
  const where: string[] = [];
  const binds: string[] = [];
  if (opts.datasetId) {
    binds.push(opts.datasetId);
    where.push(`dataset_id = $${binds.length}`);
  }
  if (opts.key) {
    binds.push(opts.key);
    where.push(`key_value = $${binds.length}`);
  }
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 2000);
  const sql =
    `select * from row_history` +
    (where.length ? ` where ${where.join(" and ")}` : "") +
    ` order by changed_at desc, id desc limit ${limit}`;
  const p = await c.prepare(sql);
  binds.forEach((b, i) => p.bindVarchar(i + 1, b));
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows.map((x) => ({
    id: String(x.id ?? ""),
    datasetId: String(x.dataset_id ?? ""),
    datasetName: String(x.dataset_name ?? ""),
    key: String(x.key_value ?? ""),
    op: String(x.op ?? "insert") as RowOp,
    before: parse(String(x.before_json ?? "")),
    after: parse(String(x.after_json ?? "")),
    at: String(x.changed_at ?? ""),
    actor: String(x.actor ?? ""),
    batch: String(x.batch ?? ""),
  }));
}
