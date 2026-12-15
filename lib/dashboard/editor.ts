import type { DashboardTile } from "@/lib/ontology/schema";

export type EditorViz = Exclude<DashboardTile["viz"], "stat"> | "kpi";
export type EditorTile = Omit<DashboardTile, "viz"> & { viz: EditorViz };

export function toEditorTiles(def: readonly DashboardTile[]): EditorTile[] {
  return def.map((t) => ({ ...t, viz: t.viz === "stat" ? "kpi" : t.viz }));
}

export function toDefTiles(tiles: readonly EditorTile[]): DashboardTile[] {
  return tiles.map((t) => ({ ...t, viz: t.viz === "kpi" ? "stat" : t.viz }) as DashboardTile);
}
