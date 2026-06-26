import { z } from "zod";

/**
 * キーストーン: オブジェクト・リンク・パイプライン・ダッシュボードを
 * すべて「宣言的定義（JSON）」として表現し、Zod で検証する。
 * UI / ストア / AI / CI はすべてこのスキーマと型を唯一の真実として参照する。
 */

export const attributeType = z.enum([
  "string",
  "text",
  "number",
  "integer",
  "date",
  "boolean",
  "enum",
]);
export type AttributeType = z.infer<typeof attributeType>;

/** 属性がどこ由来かを示す出所（Lineage と「動的追加」の可視化に使う） */
export const attributeOrigin = z.enum(["seed", "ai", "manual"]);
export type AttributeOrigin = z.infer<typeof attributeOrigin>;

export const attributeDef = z.object({
  name: z.string().min(1), // 機械キー（英数・スネーク）
  label: z.string().min(1), // 表示名（日本語可）
  type: attributeType,
  required: z.boolean().optional(),
  options: z.array(z.string()).optional(), // type=enum のとき
  pii: z.boolean().optional(), // 要配慮個人情報フラグ（D18: 将来の暗号化/アクセス制御の起点）
  origin: attributeOrigin.default("seed"),
  description: z.string().optional(),
});
export type AttributeDef = z.infer<typeof attributeDef>;

export const linkDef = z.object({
  name: z.string().min(1), // 機械キー
  label: z.string().min(1),
  to: z.string().min(1), // 参照先オブジェクト type
  cardinality: z.enum(["one", "many"]).default("one"),
});
export type LinkDef = z.infer<typeof linkDef>;

export const objectDef = z.object({
  type: z.string().min(1), // 機械キー（例: "resident"）
  label: z.string().min(1), // 表示名（例: "住民"）
  icon: z.string().optional(), // lucide アイコン名
  titleAttribute: z.string().optional(), // 一覧/詳細のタイトルに使う属性
  attributes: z.array(attributeDef),
  links: z.array(linkDef).default([]),
});
export type ObjectDef = z.infer<typeof objectDef>;

/** 取込→正規化の宣言。source の列を object の属性/リンクへマップする。 */
export const pipelineDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  source: z.object({
    kind: z.enum(["csv", "xlsx"]),
    file: z.string().min(1), // data/samples からの相対パス
    sheet: z.string().optional(),
  }),
  target: z.string().min(1), // 生成する object type
  idColumn: z.string().min(1), // object id に使う列
  map: z.array(
    z.object({ attribute: z.string(), column: z.string() }),
  ),
  linkMap: z
    .array(z.object({ link: z.string(), column: z.string() }))
    .default([]),
});
export type PipelineDef = z.infer<typeof pipelineDef>;

export const dashboardTile = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  viz: z.enum(["stat", "bar", "pie"]),
  object: z.string().min(1), // 集計対象 object type
  groupBy: z.string().optional(), // 集計キー属性（bar/pie）
});
export type DashboardTile = z.infer<typeof dashboardTile>;

export const dashboardDef = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  tiles: z.array(dashboardTile),
});
export type DashboardDef = z.infer<typeof dashboardDef>;

/**
 * 派生ルール（Action）の宣言。特定業務に依存する「連鎖の中身」をここに置き、
 * コード（汎用ルールエンジン）からは一切ハードコードしない。
 * 例: support_payment から via=[cert,survey] を辿り、被害程度→支給区分/額を導出。
 */
const ruleValue = z.union([z.string(), z.number()]);
export const ruleDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  target: z.string().min(1), // 算定対象オブジェクト type
  via: z.array(z.string()).default([]), // target から辿るリンク名の列
  sourceAttributes: z.array(z.string()), // 辿り着いたオブジェクトで読む属性（先頭の非空を採用）
  map: z.record(z.string(), z.record(z.string(), ruleValue)), // 源泉値 → {属性:値}
  default: z.record(z.string(), ruleValue), // 該当なしのとき設定する {属性:値}
});
export type RuleDef = z.infer<typeof ruleDef>;

/** ロード済み・検証済みの全定義レジストリ（唯一の真実のメモリ表現） */
export type OntologyRegistry = {
  objects: ObjectDef[];
  pipelines: PipelineDef[];
  dashboards: DashboardDef[];
  rules: RuleDef[];
};

/** type → ObjectDef の索引を作る小ヘルパ（UI/ストア共通で使用） */
export function indexObjects(objects: ObjectDef[]): Record<string, ObjectDef> {
  return Object.fromEntries(objects.map((o) => [o.type, o]));
}
