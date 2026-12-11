import { getDataset, getDatasetMeta } from "@/lib/datasets/store";
import { getObjects } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { computeDashboard } from "@/lib/dashboard/compute";
import { visibleRows } from "@/lib/accounts/context";
import { previewContour, type ContourAnalysis } from "@/lib/contour/engine";
import type { ExportDoc, ExportTable } from "@/lib/export/types";

/**
 * 書き出し対象を共通形（ExportDoc）に変換する（server専用）。
 *
 * 入口は 4 つ ―― データセット / オントロジーの型 / 業務アプリ / 分析ボード ―― だが、
 * ここで 1 つの形に揃えるので、CSV・Excel・Markdown 側は入口を意識しない。
 */

const MAX_ROWS = 100_000;

/** データセットの行をそのまま。 */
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

/** オントロジーの型の全インスタンス。列は定義の属性順・表示名で出す。 */
export async function fromObjectType(type: string): Promise<ExportDoc | null> {
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return null;
  // 画面で見えない行は書き出しにも出さない（片方だけ塞ぐと、塞いだつもりの穴になる）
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

/**
 * 分析ボードの、いまのパスの結果。
 *
 * 保存済みの定義ではなく **画面が持っている分析そのもの** を受け取る。
 * 保存を求めると、下書きのまま探っている途中の結果が書き出せない。
 * 保存済みの定義で書き出すと、画面に出ている表と中身が食い違う
 * ―― 書き出したファイルが画面と違うのは、いちばん気づけない食い違いになる。
 */
export async function fromAnalysis(
  analysis: ContourAnalysis,
  pathId: string,
): Promise<ExportDoc | null> {
  const path = analysis.paths.find((p) => p.id === pathId);
  if (!path) return null;
  // ボードは全部適用した結果を出す（画面の最後の表と同じ）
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

/**
 * 業務アプリ丸ごと。表ウィジェットはそのまま表に、集計カードとグラフは
 * 「項目と値」の表に落とす（帳票の内訳表と同じ扱い）。入力フォームは対象外。
 */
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

/** データセット名を書き出しファイル名に使うため。 */
export async function datasetName(id: string): Promise<string | null> {
  return (await getDatasetMeta(id))?.name ?? null;
}
