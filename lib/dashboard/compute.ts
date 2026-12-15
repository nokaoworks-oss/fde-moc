import type {
  DashboardTile,
  ObjectDef,
  TileForm,
  TileMeasure,
  DashboardParam,
  OntologyRegistry,
} from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { queryObjects } from "@/lib/ontology/store";
import { distinctOptions, getDatasetMeta, maxNumberSuffix } from "@/lib/datasets/store";
import { attrExpr, groupSql, measureSql, tableSql, textExpr } from "@/lib/dashboard/sql";
import { currentAccess } from "@/lib/accounts/context";
import { canOpenDashboard, rowGroupsFor, type Access } from "@/lib/accounts/scope";
import { NotEntitledError } from "@/lib/auth/session";
import {
  conditionGroupsToSql,
  kindLookup,
  type Condition,
} from "@/lib/ontology/filter";

export type ComputedTile = DashboardTile & {
  objectLabel: string;
  attrLabel?: string;
  measureLabel?: string;
  value?: number;
  data?: { key: string; count: number }[];
  cols?: { name: string; label: string; type?: string }[];
  rows?: Record<string, unknown>[];
  total?: number;
  formOptions?: Record<string, { value: string; label: string }[]>;
  formOptionErrors?: Record<string, string>;
  nextGroupNo?: string;
};

const LABELS = (o: ObjectDef | undefined) =>
  new Map((o?.attributes ?? []).map((a) => [a.name, a.label]));

const FN_LABEL: Record<string, string> = {
  count: "件数", sum: "合計", avg: "平均", min: "最小", max: "最大",
};

function restoreTypes(
  row: Record<string, unknown>,
  names: readonly string[],
  types: Map<string, string | undefined>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { __id: row.__id };
  for (const n of names) {
    const raw = String(row[n] ?? "");
    const t = types.get(n);
    if (raw === "") out[n] = "";
    else if (t === "number") {
      const v = Number(raw);
      out[n] = Number.isFinite(v) ? v : raw;
    } else if (t === "boolean") out[n] = raw === "true" ? true : raw === "false" ? false : raw;
    else out[n] = raw;
  }
  return out;
}

function measureLabelOf(m: TileMeasure | undefined, labels: Map<string, string>): string {
  const fn = m?.fn ?? "count";
  if (fn === "count" || !m?.attribute) return "件数";
  return `${labels.get(m.attribute) ?? m.attribute}の${FN_LABEL[fn] ?? fn}`;
}

async function computeForm(form: TileForm | undefined): Promise<{
  formOptions?: Record<string, { value: string; label: string }[]>;
  formOptionErrors?: Record<string, string>;
  nextGroupNo?: string;
}> {
  if (!form) return {};

  const formOptions: Record<string, { value: string; label: string }[]> = {};
  const formOptionErrors: Record<string, string> = {};
  for (const f of [...form.header, ...form.lines]) {
    const src = f.optionsFrom;
    if (!src) continue;
    try {
      formOptions[f.column] = await distinctOptions(
        src.dataset,
        src.valueColumn,
        src.labelColumn,
        src.where,
      );
    } catch (e) {
      formOptionErrors[f.column] = e instanceof Error ? e.message : "選択肢を作れませんでした";
    }
  }

  const found = await maxNumberSuffix(form.dataset, form.groupColumn, form.groupPrefix);
  if (!found) return { formOptions, formOptionErrors };
  const width = Math.max(found.width, 3);
  const nextGroupNo = `${form.groupPrefix}${String(found.max + 1).padStart(width, "0")}`;
  return { formOptions, formOptionErrors, nextGroupNo };
}

export async function computeTile(
  tile: DashboardTile,
  idx: Record<string, ObjectDef>,
  required?: readonly (readonly Condition[])[],
): Promise<ComputedTile> {
  const objDef = idx[tile.object];
  const objectLabel = objDef?.label ?? tile.object;
  const labels = LABELS(objDef);
  const filters = tile.filter ?? [];
  const match = tile.filterMatch ?? "all";
  const measureLabel = measureLabelOf(tile.measure, labels);
  const kindOf = kindLookup(objDef?.attributes ?? []);

  if (tile.viz === "field") return { ...tile, objectLabel };

  if (tile.viz === "form") {
    return { ...tile, objectLabel, ...(await computeForm(tile.form)) };
  }

  const one = async (frag: { sql: string; params: string[] }) =>
    (await queryObjects(frag.sql, frag.params))[0];

  if (tile.viz === "stat") {
    const row = await one(measureSql(tile.object, filters, tile.measure, match, kindOf, required));
    return { ...tile, objectLabel, measureLabel, value: Number(row?.v ?? 0) };
  }

  if (tile.viz === "table") {
    const names =
      tile.columns.length > 0
        ? tile.columns
        : (objDef?.attributes ?? []).slice(0, 5).map((a) => a.name);
    const types = new Map((objDef?.attributes ?? []).map((a) => [a.name, a.type]));
    const cols = names.map((n) => ({ name: n, label: labels.get(n) ?? n, type: types.get(n) }));

    const sort = (tile.sort ?? []).map((s) => ({
      ...s,
      numeric: types.get(s.attribute) === "number",
    }));
    const q = tableSql(tile.object, filters, names, sort, tile.limit ?? 50, match, kindOf, required);
    const rows = (await queryObjects(q.sql, q.params)).map((r) => restoreTypes(r, names, types));
    const total =
      tile.measure && tile.measure.fn !== "count"
        ? Number(
            (await one(measureSql(tile.object, filters, tile.measure, match, kindOf, required)))
              ?.v ?? 0,
          )
        : undefined;
    return { ...tile, objectLabel, measureLabel, cols, rows, total };
  }

  const attrLabel = tile.groupBy ? (labels.get(tile.groupBy) ?? tile.groupBy) : "";
  if (!tile.groupBy) return { ...tile, objectLabel, attrLabel, measureLabel, data: [] };
  const first = (tile.sort ?? [])[0];
  const byValue = first?.attribute === "__value" ? { order: first.order } : undefined;
  const g = groupSql(
    tile.object,
    filters,
    tile.groupBy,
    tile.measure,
    byValue,
    match,
    kindOf,
    required,
  );
  const grouped = await queryObjects(g.sql, g.params);
  const data = grouped.map((g) => ({ key: String(g.k ?? ""), count: Number(g.v ?? 0) }));
  return { ...tile, objectLabel, attrLabel, measureLabel, data };
}

export type ResolvedParam = {
  name: string;
  label: string;
  value: string;
  options: string[];
};

async function resolveParams(
  params: DashboardParam[],
  chosen: Record<string, string>,
  requiredOf: (type: string) => readonly (readonly Condition[])[] | null,
  idx: Record<string, ObjectDef>,
): Promise<ResolvedParam[]> {
  const out: ResolvedParam[] = [];
  for (const p of params) {
    const req = requiredOf(p.object);
    const r = req
      ? conditionGroupsToSql(req, attrExpr, 1, kindLookup(idx[p.object]?.attributes ?? []))
      : { sql: "true", params: [] as string[] };
    const rows = await queryObjects(
      `select distinct ${textExpr(p.attribute)} as v from objects
       where type = $1 and ${textExpr(p.attribute)} <> '' and (${r.sql})
       order by v collate ja ${p.order === "asc" ? "asc" : "desc"}`,
      [p.object, ...r.params],
    );
    const values = rows.map((r) => String(r.v ?? ""));
    const picked = chosen[p.name] && values.includes(chosen[p.name])
      ? chosen[p.name]
      : (p.defaultValue && values.includes(p.defaultValue) ? p.defaultValue : values[0] ?? "");
    out.push({ name: p.name, label: p.label, value: picked, options: values });
  }
  return out;
}

function applyParams(tile: DashboardTile, params: ResolvedParam[]): DashboardTile {
  if (!params.length || !tile.filter?.length) return tile;
  const map = new Map(params.map((p) => [p.name, p.value]));
  return {
    ...tile,
    filter: tile.filter.map((f) =>
      f.value.startsWith("$") && map.has(f.value.slice(1))
        ? { ...f, value: map.get(f.value.slice(1))! }
        : f,
    ),
  };
}

export type AppSummary = {
  id: string;
  title: string;
  group: string;
  description: string;
  tiles: number;
  purpose: "view" | "entry";
};

export type EntryInfo = {
  dataset: string;
  datasetName: string;
  key: NonNullable<OntologyRegistry["dashboards"][number]["entry"]>["key"];
  keyColumn: string;
  columns: { name: string; type: string }[];
  target: string | null;
  attributeOf: Record<string, string>;
};

export function listApps(reg: OntologyRegistry): AppSummary[] {
  return reg.dashboards
    .map((d) => ({
      id: d.id,
      title: d.title,
      group: d.group,
      description: d.description,
      tiles: d.tiles.length,
      purpose: d.purpose,
    }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.title.localeCompare(b.title));
}

export async function computeDashboard(
  id?: string,
  chosen: Record<string, string> = {},
  given?: Access,
): Promise<null | {
  id: string;
  title: string;
  tiles: ComputedTile[];
  def: DashboardTile[];
  apps: AppSummary[];
  params: ResolvedParam[];
  purpose: "view" | "entry";
  entry: EntryInfo | null;
}> {
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);

  const access = given ?? (await currentAccess());
  const visible = reg.dashboards.filter((d) => canOpenDashboard(access, d.id));
  if (id && !canOpenDashboard(access, id))
    throw new NotEntitledError("この業務アプリを開く権限がありません");
  const apps = listApps({ ...reg, dashboards: visible });

  const dash = id ? visible.find((d) => d.id === id) : visible[0];
  if (id && !dash) return null;
  if (!dash)
    return { id: "", title: "業務アプリ", tiles: [], def: [], apps, params: [], purpose: "view", entry: null };
  const requiredOf = (type: string) => rowGroupsFor(access, type);
  const params = await resolveParams(dash.params ?? [], chosen, requiredOf, idx);
  const tiles = await Promise.all(
    dash.tiles.map((t) =>
      computeTile(applyParams(t, params), idx, requiredOf(t.object) ?? undefined),
    ),
  );
  let entry: EntryInfo | null = null;
  if (dash.purpose === "entry" && dash.entry) {
    const ds = await getDatasetMeta(dash.entry.dataset);
    const pipe = reg.pipelines.find(
      (p) => p.kind === "objectify" && p.source === dash.entry!.dataset,
    );
    if (ds)
      entry = {
        dataset: ds.id,
        datasetName: ds.name,
        key: dash.entry.key,
        keyColumn: ds.keyColumn ?? ds.columns[0]?.name ?? "",
        columns: ds.columns,
        target: pipe && pipe.kind === "objectify" ? pipe.target : null,
        attributeOf:
          pipe && pipe.kind === "objectify"
            ? Object.fromEntries(pipe.map.map((m) => [m.column, m.attribute]))
            : {},
      };
  }
  return { id: dash.id, title: dash.title, tiles, def: dash.tiles, apps, params, purpose: dash.purpose, entry };
}
