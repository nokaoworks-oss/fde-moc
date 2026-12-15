import { getDataset, getDatasetMeta } from "@/lib/datasets/store";
import { getObjects } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { computeDashboard } from "@/lib/dashboard/compute";
import { visibleRows } from "@/lib/accounts/context";
import { previewContour, type ContourAnalysis } from "@/lib/contour/engine";
import type { ExportDoc, ExportTable } from "@/lib/export/types";

const MAX_ROWS = 100_000;

export async function fromDataset(id: string): Promise<ExportDoc | null> {
  const ds = await getDataset(id, MAX_ROWS);
  if (!ds) return null;
  return {
    title: ds.meta.name,
    tables: [
      {
        name: ds.meta.name,
        columns: ds.meta.columns.map((c) => ({ name: c.name, label: c.name, type: c.type })),
        rows: ds.rows,
      },
    ],
  };
}

export async function fromObjectType(type: string): Promise<ExportDoc | null> {
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return null;
  const objs = await visibleRows(type, await getObjects(type));
  return {
    title: def.label,
    tables: [
      {
        name: def.label,
        columns: [
          { name: "__id", label: "ID" },
          ...def.attributes.map((a) => ({ name: a.name, label: a.label, type: a.type })),
        ],
        rows: objs.map((o) => ({ __id: o.id, ...o.attrs })),
      },
    ],
  };
}

export async function fromAnalysis(
  analysis: ContourAnalysis,
  pathId: string,
): Promise<ExportDoc | null> {
  const path = analysis.paths.find((p) => p.id === pathId);
  if (!path) return null;
  const r = await previewContour(analysis, pathId, path.steps.length, MAX_ROWS);
  return {
    title: path.label || "分析ボード",
    tables: [
      {
        name: path.label || "分析ボード",
        columns: r.columns.map((c) => ({ name: c.name, label: c.name, type: c.type })),
        rows: r.rows,
      },
    ],
  };
}

export async function fromDashboard(
  id: string,
  chosen: Record<string, string>,
): Promise<ExportDoc> {
  const dash = await computeDashboard(id, chosen);
  if (!dash) throw new Error(`業務アプリ「${id}」は見つかりません`);
  const tables: ExportTable[] = [];

  const stats = dash.tiles.filter((t) => t.viz === "stat");
  if (stats.length)
    tables.push({
      name: "サマリー",
      columns: [
        { name: "item", label: "項目" },
        { name: "value", label: "値", type: "number" },
      ],
      rows: stats.map((t) => ({ item: t.title, value: t.value ?? 0 })),
    });

  for (const t of dash.tiles) {
    if (t.viz === "table")
      tables.push({
        name: t.title,
        columns: t.cols ?? [],
        rows: t.rows ?? [],
        total:
          t.total !== undefined && t.cols?.length
            ? { column: t.cols[t.cols.length - 1].name, value: t.total }
            : undefined,
      });
    else if (t.viz === "bar" || t.viz === "pie")
      tables.push({
        name: t.title,
        columns: [
          { name: "key", label: t.attrLabel || "区分" },
          { name: "count", label: t.measureLabel || "件数", type: "number" },
        ],
        rows: (t.data ?? []).map((d) => ({ key: d.key, count: d.count })),
        total: {
          column: "count",
          value: (t.data ?? []).reduce((a, d) => a + Number(d.count || 0), 0),
        },
      });
  }

  return {
    title: dash.title,
    subtitle: dash.params.map((p) => `${p.label}: ${p.value}`).join("　") || undefined,
    tables,
  };
}

export async function datasetName(id: string): Promise<string | null> {
  return (await getDatasetMeta(id))?.name ?? null;
}
