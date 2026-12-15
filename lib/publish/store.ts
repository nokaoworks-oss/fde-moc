import { randomBytes } from "crypto";
import { getControlConnection } from "@/lib/ontology/store";
import { LOCAL_TENANT, isValidTenantId } from "@/lib/tenants/id";

export type PublicDashboard = {
  key: string;
  dashboardId: string;
  note: string;
  createdAt: string;
  snapshot: string;
  snapshotAt: string;
};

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

export async function findPublic(key: string): Promise<PublicDashboard | null> {
  const c = await ensure();
  const p = await c.prepare("select * from public_dashboards where publish_key = $1");
  p.bindVarchar(1, key);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows[0] ? parse(rows[0]) : null;
}

export async function publish(
  dashboardId: string,
  note: string,
  snapshot: string,
): Promise<PublicDashboard> {
  const c = await ensure();
  const snapshotAt = new Date().toISOString();
  const existing = (await listPublic()).find((x) => x.dashboardId === dashboardId);
  if (existing) {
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

export async function unpublish(dashboardId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare("delete from public_dashboards where dashboard_id = $1");
  p.bindVarchar(1, dashboardId);
  await p.run();
}
