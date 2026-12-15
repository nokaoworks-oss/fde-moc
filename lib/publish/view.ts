import type { TileViz } from "@/lib/ontology/schema";

const ROW_VIZ: TileViz[] = ["table", "form", "field"];

export function isPublishable(viz: TileViz): boolean {
  return !ROW_VIZ.includes(viz);
}

export function whyNotPublishable(viz: TileViz): string | null {
  if (viz === "table") return "表は行をそのまま出すので公開しません";
  if (viz === "form" || viz === "field") return "入力欄は公開しません";
  return null;
}

export type GroupRisk = {
  groups: number;
  smallest: number;
  singletons: number;
};

export function groupRisk(data: readonly { key: string; count: number }[]): GroupRisk | null {
  if (data.length === 0) return null;
  const counts = data.map((d) => d.count);
  return {
    groups: data.length,
    smallest: Math.min(...counts),
    singletons: counts.filter((c) => c <= 1).length,
  };
}

export function danglingPublications(
  published: readonly { key: string; dashboardId: string }[],
  knownDashboards: readonly string[],
): string[] {
  const known = new Set(knownDashboards);
  return published.filter((p) => !known.has(p.dashboardId)).map((p) => p.dashboardId);
}
