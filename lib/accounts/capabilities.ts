import type { Role } from "./roles";

/**
 * 役割ごとに触れる範囲。**この表がただ 1 つの出どころ。**
 *
 * 境界はオントロジー。管理者は raw からすべてを、一般ユーザーは
 * オントロジーから右（完成したデータと、それを使う画面）だけを見る。
 * raw と加工の途中は、まだ正しいと決まっていないデータなので、
 * 業務で使う人の目に触れさせない。
 *
 * **defs に置かない。** defs は作業空間の人が画面から編集できるので、
 * ここを defs に移すと一般ユーザーが自分の見える範囲を広げられる
 * （プロジェクト規約の「入ってよいかの判定だけは defs に置かない」）。
 * 画面からも変更できない ―― 変えるにはこのファイルを直す。
 *
 * 分析ボードを一般ユーザーに開けているのは、利用者の求めでそうしている
 * （使う層にあり、加工中の確認にも使える）。ただし分析ボードは
 * データセット（raw）を起点にできるので、**ここが境界の緩いところ**になる。
 */

export type Capability =
  /** raw と加工（取り込み・接続・データセット・パイプライン） */
  | "data:raw"
  /** オントロジーの定義を変える */
  | "ontology:edit"
  /**
   * 業務アプリ（登録アプリ）からデータを登録・訂正する。
   * 書き込める先は、開いてよいと配られた登録アプリの入力先だけ（`/api/dashboard/records`）。
   * 型や属性の定義を変える力（ontology:edit）とは別に配る。
   */
  | "data:enter"
  /** 完成したデータを読む（オントロジー・ダッシュボード） */
  | "ontology:read"
  /** 分析ボード */
  | "analysis"
  /** 版と運用（ブランチ・CI/CD・リポジトリ・バックアップ） */
  | "ops"
  /** 名簿と権限 */
  | "admin:members"
  /** issue */
  | "issues";

const MEMBER: Capability[] = ["ontology:read", "analysis", "issues"];

const ALL: Capability[] = [
  "data:raw",
  "ontology:edit",
  "data:enter",
  "ontology:read",
  "analysis",
  "ops",
  "admin:members",
  "issues",
];

export function capabilitiesOf(role: Role): Capability[] {
  return role === "admin" ? ALL : MEMBER;
}

export function can(role: Role, cap: Capability): boolean {
  return capabilitiesOf(role).includes(cap);
}

/** 画面と、それを開くのに要る権限。ナビの出し分けと説明の両方がこれを見る。 */
export const SCREENS: { href: string; label: string; cap: Capability }[] = [
  // 検索結果は API と同じ関門（読める型・読める行）を通る。API の権限（api-gate）と揃える
  { href: "/search", label: "検索", cap: "ontology:read" },
  { href: "/sources", label: "データ取り込み", cap: "data:raw" },
  { href: "/connections", label: "外部データ接続", cap: "data:raw" },
  { href: "/datasets", label: "データセット", cap: "data:raw" },
  { href: "/pipelines", label: "パイプライン", cap: "data:raw" },
  { href: "/ontology", label: "オントロジー", cap: "ontology:read" },
  { href: "/analysis", label: "分析ボード", cap: "analysis" },
  { href: "/dashboard", label: "業務アプリ", cap: "ontology:read" },
  // 全体図は raw だが、切り出した来歴ファイルは業務ごとに配れる（画面の中で分かれる）
  { href: "/lineage", label: "データ来歴", cap: "ontology:read" },
  { href: "/branching", label: "ブランチ管理", cap: "ops" },
  { href: "/ci", label: "CI / CD", cap: "ops" },
  { href: "/issues", label: "issue管理", cap: "issues" },
  { href: "/repository", label: "リポジトリ", cap: "ops" },
  { href: "/backups", label: "バックアップ", cap: "ops" },
  { href: "/accounts", label: "アカウント管理", cap: "admin:members" },
  { href: "/access", label: "アクセス管理", cap: "admin:members" },
];
