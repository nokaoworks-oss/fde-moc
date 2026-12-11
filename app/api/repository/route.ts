import { NextResponse } from "next/server";
import { readFoldersConfig } from "@/lib/repository/folders";
import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { countByType } from "@/lib/ontology/store";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type RepoCategory =
  | "dataset"
  | "connection"
  | "pipeline"
  | "ontology"
  | "contour"
  | "workshop"
  | "lineage";

export type RepoItem = {
  id: string;
  name: string;
  category: RepoCategory;
  href: string;
  meta?: string;
};

async function getRoute() {
  const [reg, datasets, counts, foldersConfig] = await Promise.all([
    loadRegistry(),
    listDatasets(),
    countByType(),
    readFoldersConfig(),
  ]);

  const items: RepoItem[] = [];

  for (const d of datasets) {
    items.push({
      id: `dataset:${d.id}`,
      name: d.name,
      category: "dataset",
      href: `/datasets?id=${d.id}`,
      meta: `${d.rowCount}行`,
    });
  }

  for (const c of reg.connections) {
    items.push({
      id: `connection:${c.id}`,
      name: c.label,
      category: "connection",
      href: "/connections",
    });
  }

  for (const p of reg.pipelines) {
    items.push({
      id: `pipeline:${p.id}`,
      name: p.label,
      category: "pipeline",
      href: "/pipelines",
    });
  }

  for (const o of reg.objects) {
    items.push({
      id: `ontology:${o.type}`,
      name: o.label,
      category: "ontology",
      href: `/ontology?type=${o.type}`,
      meta: `${counts[o.type] ?? 0}件`,
    });
  }

  for (const c of reg.contours) {
    items.push({
      id: `contour:${c.id}`,
      name: c.label,
      category: "contour",
      href: "/analysis",
    });
  }

  for (const d of reg.dashboards) {
    items.push({
      id: `workshop:${d.id}`,
      name: d.title,
      category: "workshop",
      href: "/dashboard",
    });
  }

  for (const l of reg.lineageViews) {
    items.push({
      id: `lineage:${l.id}`,
      name: l.label,
      category: "lineage",
      href: `/lineage?view=${l.id}`,
      meta: `${l.nodeIds.length}ノード`,
    });
  }

  return NextResponse.json({ items, foldersConfig });
}

export const GET = withRoute(getRoute);
