import type {
  AppEntry,
  AttributeType,
  ConnectionDef,
  DashboardDef,
  FieldKind,
  TileField,
} from "@/lib/ontology/schema";
import type { RowChange } from "@/lib/datasets/history";

/**
 * 登録アプリ（データを書くアプリ）の判断。**純関数・副作用なし。**
 *
 * 入力先の選び方・取込との食い違い・項目の自動配置・来歴の導き方は、動かして確かめるのが
 * 難しい（DB と画面が要る）ので、判断だけここに切り出してテストする。
 */

/** 入力先のデータセットにしている業務アプリ（その入力先を壊す操作の前に、人へ見せる）。 */
export function entryTargetsOf(
  dashboards: readonly Pick<DashboardDef, "id" | "title" | "purpose" | "entry">[],
  datasetId: string,
): { id: string; title: string }[] {
  return dashboards
    .filter((d) => d.purpose === "entry" && d.entry?.dataset === datasetId)
    .map((d) => ({ id: d.id, title: d.title }));
}

/**
 * このデータセットへ **全置換** で書き込む外部データ接続。
 * 全置換は取込のたびに全行が入れ替わるので、画面から登録した行は消える。
 * 接続は名前（`dataset`）でデータセットを指す。
 */
export function replacingConnections(
  connections: readonly Pick<ConnectionDef, "id" | "label" | "dataset" | "transaction" | "source">[],
  datasetName: string,
): { id: string; label: string }[] {
  return connections
    .filter((c) => c.source && c.dataset === datasetName && c.transaction === "replace")
    .map((c) => ({ id: c.id, label: c.label }));
}

/** 全置換の取込の前に、人に見せる注意（確認されたら実行してよい）。 */
export function replaceWarning(
  datasetName: string,
  apps: readonly { id: string; title: string }[],
): string | null {
  if (apps.length === 0) return null;
  const names = apps.map((a) => `「${a.title}」`).join("、");
  return (
    `「${datasetName}」は業務アプリ${names}の入力先です。全置換で取り込むと、` +
    `全行が入れ替わり、画面から登録した行は消えます（取り消せません）。続けますか？`
  );
}

/** 入力先を選ぶときの注意。全置換の接続が繋がっていると、手入力は取込のたびに消える。 */
export function entrySetupWarnings(
  datasetName: string,
  replacing: readonly { id: string; label: string }[],
): string[] {
  if (replacing.length === 0) return [];
  const names = replacing.map((c) => `「${c.label}」`).join("、");
  return [
    `外部データ接続${names}は「${datasetName}」へ全置換で書き込みます。` +
      `取込のたびに全行が入れ替わるので、このアプリから登録した行は消えます。` +
      `追記か差分マージに変えると残ります。`,
  ];
}

/** 列の型 → 自動配置する項目の種類。 */
export function kindForColumn(type: AttributeType): { kind: FieldKind; options: string[] } {
  switch (type) {
    case "number":
      return { kind: "number", options: [] };
    case "date":
      return { kind: "date", options: [] };
    // 真偽は、保存の値（true/false）そのものを選ばせる。画面の言い換えで値がずれないようにする
    case "boolean":
      return { kind: "dropdown", options: ["true", "false"] };
    default:
      return { kind: "text", options: [] };
  }
}

export type PlacedField = { title: string; width: "half" | "full"; field: TileField };

/**
 * 既存のデータセットの列から、入力項目を自動で並べる（列の並び順のまま）。
 * 主キーは自動採番ならレコード番号（読むだけ）、業務キーなら必須の入力欄。
 */
export function layoutFields(
  columns: readonly { name: string; type: AttributeType }[],
  keyColumn: string,
  keyMode: AppEntry["key"]["mode"],
): PlacedField[] {
  const base = { options: [] as string[], required: false, create: false };
  const out: PlacedField[] = [];
  for (const c of columns) {
    if (c.name === keyColumn) {
      out.push(
        keyMode === "auto"
          ? { title: c.name, width: "half", field: { ...base, kind: "recordNo" } }
          : { title: c.name, width: "half", field: { ...base, ...kindForColumn(c.type), column: c.name, required: true } },
      );
      continue;
    }
    const k = kindForColumn(c.type);
    out.push({ title: c.name, width: "half", field: { ...base, ...k, column: c.name } });
  }
  return out;
}

/**
 * 変更履歴から、その行の作成・更新（誰が・いつ）を導く。
 *
 * 取込で入った行も、**取り込み操作をした人と時刻**を作成・更新として出す
 * （全置換・登録時の取込は行ごとの履歴を持たず「(全行)」の要約 1 件なので、それを使う）。
 * 要約が最新の全置換より新しい行ごとの履歴だけを数える ―― 全置換で入れ替わる前の行の
 * 履歴は、いまの行のものではない。履歴がまったく無ければ空（無いものを作らない）。
 *
 * `changes` は新しい順（listChanges の返す順）。
 */
export const IMPORT_KEY = "(全行)";

export type EntryMeta = {
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
};

export function deriveMeta(changes: readonly RowChange[], key: string): EntryMeta | null {
  const imports = changes.filter((c) => c.key === IMPORT_KEY);
  const latestImport = imports[0]; // 新しい順
  const mine = changes.filter(
    (c) => c.key === key && (!latestImport || c.at >= latestImport.at) && c.op !== "delete",
  );
  const inserts = mine.filter((c) => c.op === "insert");
  const created = inserts.length > 0 ? inserts[inserts.length - 1] : latestImport;
  const updated = mine[0] ?? latestImport;
  if (!created || !updated) return null;
  return {
    createdBy: created.actor,
    createdAt: created.at,
    updatedBy: updated.actor,
    updatedAt: updated.at,
  };
}
