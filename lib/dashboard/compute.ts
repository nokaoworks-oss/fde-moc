import type {
  DashboardTile,
  ObjectDef,
  TileFilter,
  TileForm,
  TileMeasure,
  DashboardParam,
} from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { getObjects, type StoredObject } from "@/lib/ontology/store";
import { getDataset } from "@/lib/datasets/store";

/**
 * ワークショップのウィジェットを実データで計算する（server専用）。
 * ダッシュボード表示・ライブプレビュー双方で共用（定義駆動＝ハードコードなし）。
 *
 * 絞り込み → 集計 → 並び替え の順に、どのウィジェット種別でも同じ規則で適用する。
 * 業務固有の計算（勘定科目の残高など）はここに書かず、パイプラインと defs 側で表現する。
 */

export type ComputedTile = DashboardTile & {
  objectLabel: string;
  attrLabel?: string;
  measureLabel?: string; // 「金額の合計」など、何を測ったか
  value?: number; // stat
  data?: { key: string; count: number }[]; // bar/pie（count は集計値）
  cols?: { name: string; label: string; type?: string }[]; // table（type は表示整形に使う）
  rows?: Record<string, unknown>[]; // table
  total?: number; // table の集計対象列の合計（会計の合計行など）
  /** form: 選択肢をサーバで解決して渡す（クライアントが追加取得しなくて済む） */
  formOptions?: Record<string, { value: string; label: string }[]>;
  /** form: 次の伝票番号の候補（採番の衝突を避ける） */
  nextGroupNo?: string;
};

const LABELS = (o: ObjectDef | undefined) =>
  new Map((o?.attributes ?? []).map((a) => [a.name, a.label]));

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** 絞り込み条件を1件のオブジェクトに適用する。 */
/** 大小比較。両方が数値なら数値で、そうでなければ文字列で比べる。 */
function cmp(a: unknown, b: string): number {
  const na = Number(String(a ?? "").replace(/,/g, ""));
  const nb = Number(String(b).replace(/,/g, ""));
  if (String(a ?? "").trim() !== "" && b.trim() !== "" && Number.isFinite(na) && Number.isFinite(nb))
    return na === nb ? 0 : na < nb ? -1 : 1;
  const sa = String(a ?? "");
  return sa === b ? 0 : sa < b ? -1 : 1;
}

function matches(attrs: Record<string, unknown>, filters: TileFilter[]): boolean {
  return filters.every((f) => {
    const raw = attrs[f.attribute];
    const s = String(raw ?? "");
    switch (f.op) {
      case "ne": return s !== f.value;
      case "contains": return s.includes(f.value);
      // 数値として読めるなら数値で、読めないなら文字列で比べる。
      // 日付（2026-08-31）は文字列比較で正しく前後関係が出るので、期間の絞り込みに使える。
      case "gt": return cmp(raw, f.value) > 0;
      case "lt": return cmp(raw, f.value) < 0;
      case "gte": return cmp(raw, f.value) >= 0;
      case "lte": return cmp(raw, f.value) <= 0;
      default: return s === f.value;
    }
  });
}

/** 集計値を出す。count は件数、それ以外は指定属性の数値集計。 */
function measureOf(objs: StoredObject[], m: TileMeasure | undefined): number {
  const fn = m?.fn ?? "count";
  if (fn === "count" || !m?.attribute) return objs.length;
  const vals = objs.map((o) => num(o.attrs[m.attribute as string]));
  if (!vals.length) return 0;
  switch (fn) {
    case "sum": return vals.reduce((a, b) => a + b, 0);
    case "avg": return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    case "min": return Math.min(...vals);
    case "max": return Math.max(...vals);
    default: return objs.length;
  }
}

const FN_LABEL: Record<string, string> = {
  count: "件数", sum: "合計", avg: "平均", min: "最小", max: "最大",
};

function measureLabelOf(m: TileMeasure | undefined, labels: Map<string, string>): string {
  const fn = m?.fn ?? "count";
  if (fn === "count" || !m?.attribute) return "件数";
  return `${labels.get(m.attribute) ?? m.attribute}の${FN_LABEL[fn] ?? fn}`;
}

/**
 * 伝票入力ウィジェットの下ごしらえ: マスタから選択肢を解決し、次の伝票番号を採番する。
 * 画面側でマスタを引き直さずに済むよう、サーバでまとめて返す。
 */
async function computeForm(form: TileForm | undefined): Promise<{
  formOptions?: Record<string, { value: string; label: string }[]>;
  nextGroupNo?: string;
}> {
  if (!form) return {};
  const ds = await getDataset(form.dataset);
  if (!ds) return {};

  const formOptions: Record<string, { value: string; label: string }[]> = {};
  for (const f of [...form.header, ...form.lines]) {
    if (!f.optionsFrom) continue;
    const master = await getDataset(f.optionsFrom.dataset);
    if (!master) continue;
    const seen = new Set<string>();
    formOptions[f.column] = master.rows
      .map((r) => ({
        value: String(r[f.optionsFrom!.valueColumn] ?? ""),
        label: String(r[f.optionsFrom!.labelColumn] ?? ""),
      }))
      .filter((o) => o.value !== "" && !seen.has(o.value) && seen.add(o.value) !== undefined);
  }

  // 既存の伝票番号 <prefix><数字> の最大値 +1 を候補にする
  const re = new RegExp(`^${form.groupPrefix}(\\d+)$`);
  let max = 0;
  let width = 3;
  for (const r of ds.rows) {
    const m = re.exec(String(r[form.groupColumn] ?? ""));
    if (m) {
      max = Math.max(max, Number(m[1]));
      width = Math.max(width, m[1].length);
    }
  }
  return { formOptions, nextGroupNo: `${form.groupPrefix}${String(max + 1).padStart(width, "0")}` };
}

export async function computeTile(
  tile: DashboardTile,
  idx: Record<string, ObjectDef>,
): Promise<ComputedTile> {
  const objDef = idx[tile.object];
  const objectLabel = objDef?.label ?? tile.object;
  const labels = LABELS(objDef);
  const filters = tile.filter ?? [];
  const all = await getObjects(tile.object);
  const objs = filters.length ? all.filter((o) => matches(o.attrs, filters)) : all;
  const measureLabel = measureLabelOf(tile.measure, labels);

  if (tile.viz === "form") {
    return { ...tile, objectLabel, ...(await computeForm(tile.form)) };
  }

  if (tile.viz === "stat") {
    return { ...tile, objectLabel, measureLabel, value: measureOf(objs, tile.measure) };
  }

  if (tile.viz === "table") {
    // 列未指定なら定義の先頭数属性を既定に
    const names =
      tile.columns.length > 0
        ? tile.columns
        : (objDef?.attributes ?? []).slice(0, 5).map((a) => a.name);
    const types = new Map((objDef?.attributes ?? []).map((a) => [a.name, a.type]));
    const cols = names.map((n) => ({ name: n, label: labels.get(n) ?? n, type: types.get(n) }));

    const sorted = [...objs];
    if (tile.sort) {
      const { attribute, order } = tile.sort;
      const numeric = objDef?.attributes.find((a) => a.name === attribute)?.type === "number";
      sorted.sort((a, b) => {
        const av = a.attrs[attribute], bv = b.attrs[attribute];
        const c = numeric
          ? num(av) - num(bv)
          : String(av ?? "").localeCompare(String(bv ?? ""));
        return order === "desc" ? -c : c;
      });
    }
    const rows = sorted.slice(0, tile.limit ?? 50).map((o) => {
      const r: Record<string, unknown> = { __id: o.id };
      for (const c of names) r[c] = o.attrs[c] ?? "";
      return r;
    });
    // 集計指定があれば合計行の値も返す（試算表の「合計」など）
    const total = tile.measure && tile.measure.fn !== "count" ? measureOf(objs, tile.measure) : undefined;
    return { ...tile, objectLabel, measureLabel, cols, rows, total };
  }

  // bar / pie: グループごとに集計値を出す
  const attrLabel = tile.groupBy ? (labels.get(tile.groupBy) ?? tile.groupBy) : "";
  const groups = new Map<string, StoredObject[]>();
  if (tile.groupBy)
    for (const o of objs) {
      const v = o.attrs[tile.groupBy];
      const key = v === undefined || v === null || v === "" ? "(未設定)" : String(v);
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(o);
    }
  let data = [...groups.entries()].map(([key, list]) => ({
    key,
    count: measureOf(list, tile.measure),
  }));
  if (tile.sort?.attribute === "__value") data.sort((a, b) => (tile.sort!.order === "desc" ? b.count - a.count : a.count - b.count));
  else data = data.sort((a, b) => a.key.localeCompare(b.key));
  return { ...tile, objectLabel, attrLabel, measureLabel, data };
}

export type ResolvedParam = {
  name: string;
  label: string;
  value: string;
  options: string[];
};

/** パラメータの選択肢を実データから作り、選択値を決める。 */
async function resolveParams(
  params: DashboardParam[],
  chosen: Record<string, string>,
): Promise<ResolvedParam[]> {
  const out: ResolvedParam[] = [];
  for (const p of params) {
    const objs = await getObjects(p.object);
    const values = [...new Set(objs.map((o) => String(o.attrs[p.attribute] ?? "")).filter(Boolean))]
      .sort((a, b) => (p.order === "asc" ? a.localeCompare(b) : b.localeCompare(a)));
    const picked = chosen[p.name] && values.includes(chosen[p.name])
      ? chosen[p.name]
      : (p.defaultValue && values.includes(p.defaultValue) ? p.defaultValue : values[0] ?? "");
    out.push({ name: p.name, label: p.label, value: picked, options: values });
  }
  return out;
}

/** タイルの絞り込み値の "$name" を、選ばれたパラメータ値に置き換える。 */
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

/**
 * 業務アプリを1つ実データで計算して返す。あわせて全アプリの一覧（切替用）も返す。
 * id 省略時は先頭のアプリ。chosen は実行時パラメータ（年度選択など）の選択値。
 */
export async function computeDashboard(
  id?: string,
  chosen: Record<string, string> = {},
): Promise<{
  id: string;
  title: string;
  tiles: ComputedTile[];
  apps: { id: string; title: string }[];
  params: ResolvedParam[];
}> {
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);
  const apps = reg.dashboards
    .map((d) => ({ id: d.id, title: d.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const dash = (id && reg.dashboards.find((d) => d.id === id)) || reg.dashboards[0];
  if (!dash) return { id: "", title: "ワークショップ", tiles: [], apps, params: [] };
  const params = await resolveParams(dash.params ?? [], chosen);
  const tiles = await Promise.all(dash.tiles.map((t) => computeTile(applyParams(t, params), idx)));
  return { id: dash.id, title: dash.title, tiles, apps, params };
}
