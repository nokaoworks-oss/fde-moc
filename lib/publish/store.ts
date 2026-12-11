import { randomBytes } from "crypto";
import { getControlConnection } from "@/lib/ontology/store";
import { LOCAL_TENANT, isValidTenantId } from "@/lib/tenants/id";

/**
 * 一般公開しているダッシュボードの置き場（コントロール DB, server 専用）。
 *
 * **defs ではなく DB に置く。** defs は作業空間の人が画面から編集できるので、
 * 公開の可否を defs に置くと `ontology:edit` を持つ人が自分で世の中に出せてしまう。
 * 入ってよいかを判定するものを、入る側が書き換えられてはいけない（規約の唯一の例外）。
 * 書けるのは管理者だけ（関門は `api-gate.ts` の `/api/access`）。
 *
 * **鍵は推測できないものにする。** `generateId` は `Math.random()` なので使わない
 * ―― 乱数の質が要るのはここだけなので、ここだけ crypto を使う。
 */

export type PublicDashboard = {
  key: string;
  dashboardId: string;
  /** 公開ページに出す但し書き（「2026年12月11日時点の集計」など）。 */
  note: string;
  createdAt: string;
  /**
   * 公開した時点の**中身そのもの**（`PublicSnapshot` を JSON にしたもの）。
   *
   * 公開ページは毎回これを返す ―― 最新データで計算し直さない。計算し直すと、
   * 管理者が「1 件だけのまとまりが 1 個」と確かめて承認した翌週に、
   * データが入れ替わって 30 個になっていても、**誰も承認していない中身が
   * 同じリンクから出続ける**。写しなら、変えるには人がもう一度承認する。
   */
  snapshot: string;
  /** 写しを取った時刻。公開ページにも出す ―― 止まった数字を日付無しで出さない。 */
  snapshotAt: string;
};

/**
 * 公開を受け持つ作業空間。**要求ではなく設定で決める**
 * （`FDEMOC_SERVICE_TENANT` と同じ理由 ―― 名乗った値で置き場所を選ばせない）。
 */
export function publicTenant(): string {
  const t = process.env.FDEMOC_PUBLIC_TENANT ?? "";
  return t && isValidTenantId(t) ? t : LOCAL_TENANT;
}

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists public_dashboards (
       publish_key varchar primary key, dashboard_id varchar, note varchar, created_at varchar
     )`,
  );
  await c.run("alter table public_dashboards add column if not exists snapshot varchar");
  await c.run("alter table public_dashboards add column if not exists snapshot_at varchar");
  return c;
}

function parse(x: Record<string, unknown>): PublicDashboard {
  return {
    key: String(x.publish_key),
    dashboardId: String(x.dashboard_id),
    note: String(x.note ?? ""),
    createdAt: String(x.created_at ?? ""),
    snapshot: String(x.snapshot ?? ""),
    snapshotAt: String(x.snapshot_at ?? ""),
  };
}

export async function listPublic(): Promise<PublicDashboard[]> {
  const c = await ensure();
  const r = await c.run("select * from public_dashboards order by created_at desc");
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parse);
}

/** 鍵で引く。公開を止めてあれば null ―― 止めた瞬間に鍵が効かなくなる。 */
export async function findPublic(key: string): Promise<PublicDashboard | null> {
  const c = await ensure();
  const p = await c.prepare("select * from public_dashboards where publish_key = $1");
  p.bindVarchar(1, key);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows[0] ? parse(rows[0]) : null;
}

/**
 * 公開する。**同じアプリを 2 回公開しても鍵は増やさない**
 * ―― 鍵が増えると、止めたつもりで別の鍵が生きている状態になる。
 */
export async function publish(
  dashboardId: string,
  note: string,
  snapshot: string,
): Promise<PublicDashboard> {
  const c = await ensure();
  const snapshotAt = new Date().toISOString();
  const existing = (await listPublic()).find((x) => x.dashboardId === dashboardId);
  if (existing) {
    // 公開し直し＝写しの取り直し。鍵は増やさない（止めたつもりで別の鍵が生きる状態を作らない）
    const u = await c.prepare(
      "update public_dashboards set note = $1, snapshot = $2, snapshot_at = $3 where publish_key = $4",
    );
    u.bindVarchar(1, note);
    u.bindVarchar(2, snapshot);
    u.bindVarchar(3, snapshotAt);
    u.bindVarchar(4, existing.key);
    await u.run();
    return { ...existing, note, snapshot, snapshotAt };
  }
  const row: PublicDashboard = {
    // 32 バイト = 64 桁の 16 進。総当たりで当てられない長さにする
    key: randomBytes(32).toString("hex"),
    dashboardId,
    note,
    createdAt: snapshotAt,
    snapshot,
    snapshotAt,
  };
  const p = await c.prepare("insert into public_dashboards values ($1,$2,$3,$4,$5,$6)");
  p.bindVarchar(1, row.key);
  p.bindVarchar(2, row.dashboardId);
  p.bindVarchar(3, row.note);
  p.bindVarchar(4, row.createdAt);
  p.bindVarchar(5, row.snapshot);
  p.bindVarchar(6, row.snapshotAt);
  await p.run();
  return row;
}

/** 公開を止める。鍵の行ごと消すので、配ったリンクはその場で効かなくなる。 */
export async function unpublish(dashboardId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare("delete from public_dashboards where dashboard_id = $1");
  p.bindVarchar(1, dashboardId);
  await p.run();
}
