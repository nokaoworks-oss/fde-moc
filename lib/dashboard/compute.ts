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

/**
 * ダッシュボードのウィジェットを実データで計算する（server専用）。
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
  /** form: 選択肢を作れなかった項目とその理由（黙って空にしない） */
  formOptionErrors?: Record<string, string>;
  /** form: 次の伝票番号の候補（採番の衝突を避ける） */
  nextGroupNo?: string;
};

const LABELS = (o: ObjectDef | undefined) =>
  new Map((o?.attributes ?? []).map((a) => [a.name, a.label]));

const FN_LABEL: Record<string, string> = {
  count: "件数", sum: "合計", avg: "平均", min: "最小", max: "最大",
};

/**
 * 表のセルを、保存されている型に戻す。
 *
 * SQL は文字列で返すが、属性は定義された型で保存されている（数値は数値、真偽は真偽）。
 * 文字列のまま返すと、Excel 書き出しの数値セルや画面の桁区切りが崩れる。
 * 数値として読めない値は文字列のまま残す ―― 勝手に 0 にすると、
 * 入力の誤りを画面が握りつぶすことになる。
 */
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

/**
 * 伝票入力ウィジェットの下ごしらえ: マスタから選択肢を解決し、次の伝票番号を採番する。
 * 画面側でマスタを引き直さずに済むよう、サーバでまとめて返す。
 */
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
      // 選択肢はマスタ全体ではなく、条件に合う行だけを SQL で取る
      formOptions[f.column] = await distinctOptions(
        src.dataset,
        src.valueColumn,
        src.labelColumn,
        src.where,
      );
    } catch (e) {
      // 選択肢が空のまま黙って開くと、定義の間違いに誰も気づけない
      formOptionErrors[f.column] = e instanceof Error ? e.message : "選択肢を作れませんでした";
    }
  }

  // 既存の伝票番号 <prefix><数字> の最大値 +1 を候補にする（SQL で求める＝件数に依らない）
  const found = await maxNumberSuffix(form.dataset, form.groupColumn, form.groupPrefix);
  if (!found) return { formOptions, formOptionErrors };
  const width = Math.max(found.width, 3);
  const nextGroupNo = `${form.groupPrefix}${String(found.max + 1).padStart(width, "0")}`;
  return { formOptions, formOptionErrors, nextGroupNo };
}

export async function computeTile(
  tile: DashboardTile,
  idx: Record<string, ObjectDef>,
  /**
   * アクセス権の行の条件（`rowGroupsFor`）。`undefined` は行の制限なし。
   * ウィジェット側の条件とは別に渡す ―― ウィジェットの条件は「どれか（any）」に
   * できるので、混ぜると権限の条件まで or の片側になる。
   */
  required?: readonly (readonly Condition[])[],
): Promise<ComputedTile> {
  const objDef = idx[tile.object];
  const objectLabel = objDef?.label ?? tile.object;
  const labels = LABELS(objDef);
  const filters = tile.filter ?? [];
  const match = tile.filterMatch ?? "all";
  const measureLabel = measureLabelOf(tile.measure, labels);
  // 絞り込みの比べ方は属性の型で決める（検証ルールと同じ規則＝件数が一致する）
  const kindOf = kindLookup(objDef?.attributes ?? []);

  // 入力項目は集計しない。値は記録の読み書き（/api/objects/record）で扱う
  if (tile.viz === "field") return { ...tile, objectLabel };

  if (tile.viz === "form") {
    return { ...tile, objectLabel, ...(await computeForm(tile.form)) };
  }

  // 以下はすべて DB 側で絞り込み・集計する。全件を JS へ運ぶと件数に比例して遅くなる。
  const one = async (frag: { sql: string; params: string[] }) =>
    (await queryObjects(frag.sql, frag.params))[0];

  if (tile.viz === "stat") {
    const row = await one(measureSql(tile.object, filters, tile.measure, match, kindOf, required));
    return { ...tile, objectLabel, measureLabel, value: Number(row?.v ?? 0) };
  }

  if (tile.viz === "table") {
    // 列未指定なら定義の先頭数属性を既定に
    const names =
      tile.columns.length > 0
        ? tile.columns
        : (objDef?.attributes ?? []).slice(0, 5).map((a) => a.name);
    const types = new Map((objDef?.attributes ?? []).map((a) => [a.name, a.type]));
    const cols = names.map((n) => ({ name: n, label: labels.get(n) ?? n, type: types.get(n) }));

    // 並び替えは複数キーを順に見る（区分順、その中で科目コード順）。数値列は数値として並べる。
    const sort = (tile.sort ?? []).map((s) => ({
      ...s,
      numeric: types.get(s.attribute) === "number",
    }));
    const q = tableSql(tile.object, filters, names, sort, tile.limit ?? 50, match, kindOf, required);
    // 絞り込み・並び替え・件数制限は DB 側で済んでいる。ここで触るのは表示する分だけ
    // （既定 50 件・最大 500 件）なので、件数が増えても重くならない。
    const rows = (await queryObjects(q.sql, q.params)).map((r) => restoreTypes(r, names, types));
    // 集計指定があれば合計行の値も返す（試算表の「合計」など）
    const total =
      tile.measure && tile.measure.fn !== "count"
        ? Number(
            (await one(measureSql(tile.object, filters, tile.measure, match, kindOf, required)))
              ?.v ?? 0,
          )
        : undefined;
    return { ...tile, objectLabel, measureLabel, cols, rows, total };
  }

  // bar / pie: グループごとに集計値を出す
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

/** パラメータの選択肢を実データから作り、選択値を決める。 */
async function resolveParams(
  params: DashboardParam[],
  chosen: Record<string, string>,
  /** 型 → アクセス権の行の条件。選択肢も見えない行からは作らない。 */
  requiredOf: (type: string) => readonly (readonly Condition[])[] | null,
  idx: Record<string, ObjectDef>,
): Promise<ResolvedParam[]> {
  const out: ResolvedParam[] = [];
  for (const p of params) {
    // 選択肢を全行から作ると、**値そのものが漏れる**
    // （見えない地区の名前が、絞り込みの選択肢として並ぶ）
    const req = requiredOf(p.object);
    const r = req
      ? conditionGroupsToSql(req, attrExpr, 1, kindLookup(idx[p.object]?.attributes ?? []))
      : { sql: "true", params: [] as string[] };
    // 選択肢は DISTINCT で取る（年度を出すために仕訳を全件運ぶ必要はない）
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
/** 一覧に出すための、業務アプリ 1 本の見出し。 */
export type AppSummary = {
  id: string;
  title: string;
  group: string;
  description: string;
  tiles: number;
  /** 参照（グラフ・表を見る）か登録（データを書く）か */
  purpose: "view" | "entry";
};

/** 登録アプリの入力先（画面が項目を置くために要る情報）。 */
export type EntryInfo = {
  dataset: string;
  datasetName: string;
  key: NonNullable<OntologyRegistry["dashboards"][number]["entry"]>["key"];
  keyColumn: string;
  columns: { name: string; type: string }[];
  /** 入力先をオントロジーへ反映する型。無ければ null（オブジェクト化が未設定） */
  target: string | null;
  /** 列 → オントロジーの属性名（一覧の表の列を、型の属性から引くために使う） */
  attributeOf: Record<string, string>;
};

/**
 * 業務アプリの見出しだけを並べる。
 *
 * 一覧を出すのに中身（タイル）を計算しない ―― 一覧を開くたびに
 * 全アプリ分の SQL が走ると、アプリが増えるほど一覧が重くなる。
 */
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
  /**
   * 範囲を外から渡す。省略すると「いまログインしている人」の範囲。
   * 一般公開の口だけが `publicAccess()` を渡す（そこにはログインしている人がいない）。
   */
  given?: Access,
): Promise<null | {
  id: string;
  title: string;
  tiles: ComputedTile[];
  /**
   * 保存すべき「定義そのもの」。tiles はパラメータを当てはめた**計算結果**なので、
   * これを編集して保存し直すと "$year" のような参照が、そのとき選ばれていた値に
   * 焼き付いて壊れる。編集と保存は必ずこちらを使うこと。
   */
  def: DashboardTile[];
  apps: AppSummary[];
  params: ResolvedParam[];
  purpose: "view" | "entry";
  entry: EntryInfo | null;
}> {
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);

  /*
   * 業務アプリは **アプリ単位で配る**。中のウィジェットが読む型までは問わない。
   *
   * そうしないと「健康調査の中身は見せないが、要確認者の件数だけ統括に見せる」が
   * 書けない（件数を出すには型が読めている必要がある）。
   * 代わりに **これは意図して開けた穴** なので、アクセス管理の画面と CI で
   * 「この業務アプリは、この業務に入っていない型の行を表に出す」を挙げて見せる
   * （`dashboardLeaks`）。黙って通すのではなく、見えるようにして人に判断させる。
   */
  const access = given ?? (await currentAccess());
  const visible = reg.dashboards.filter((d) => canOpenDashboard(access, d.id));
  if (id && !canOpenDashboard(access, id))
    throw new NotEntitledError("この業務アプリを開く権限がありません");
  const apps = listApps({ ...reg, dashboards: visible });

  // **名指ししたものが無ければ、黙って別のものに落とさない。**
  // 先頭に落とすと、消えたアプリの公開リンクが別のアプリを映したり、
  // 公開前のプレビューが「公開する相手とは別のアプリ」を見せたりする
  // （実際にそうなっていた）。無いなら無いと言って、呼ぶ側に 404 を返させる。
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
