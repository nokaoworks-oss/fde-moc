import { z } from "zod";
import { computeDashboard } from "@/lib/dashboard/compute";
import { loadRegistry } from "@/lib/defs/loader";
import { runWithTenant } from "@/lib/tenants/context";
import { findPublic, publicTenant } from "@/lib/publish/store";
import { isPublishable } from "@/lib/publish/view";
import { publicAccess } from "@/lib/accounts/scope";
import type { ComputedTile } from "@/lib/dashboard/compute";

export type PublicSnapshot = {
  title: string;
  params: { label: string; value: string }[];
  tiles: ComputedTile[];
  hidden: number;
};

const SnapshotSchema = z.object({
  title: z.string(),
  params: z.array(z.object({ label: z.string(), value: z.string() })),
  tiles: z.array(z.unknown()),
  hidden: z.number(),
});

export type PublicView = PublicSnapshot & {
  note: string;
  snapshotAt: string;
};

export async function buildSnapshot(dashboardId: string): Promise<PublicSnapshot | null> {
  const dash = await computeDashboard(dashboardId, {}, publicAccess(dashboardId));
  if (!dash) return null;
  return {
    title: dash.title,
    params: dash.params.map((p) => ({ label: p.label, value: p.value })),
    tiles: dash.tiles.filter((t) => isPublishable(t.viz)),
    hidden: dash.tiles.filter((t) => !isPublishable(t.viz)).length,
  };
}

export async function publicView(key: string): Promise<PublicView | null> {
  if (!/^[0-9a-f]{64}$/.test(key)) return null;

  return runWithTenant(publicTenant(), async () => {
    const row = await findPublic(key);
    if (!row || !row.snapshot) return null;

    const reg = await loadRegistry();
    if (!reg.dashboards.some((d) => d.id === row.dashboardId)) return null;

    const parsed = SnapshotSchema.safeParse(JSON.parse(row.snapshot));
    if (!parsed.success) return null;

    return {
      title: parsed.data.title,
      params: parsed.data.params,
      tiles: parsed.data.tiles as ComputedTile[],
      hidden: parsed.data.hidden,
      note: row.note,
      snapshotAt: row.snapshotAt,
    };
  });
}
