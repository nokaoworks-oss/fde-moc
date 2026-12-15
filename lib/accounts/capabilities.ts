import type { Role } from "./roles";

export type Capability =
  | "data:raw"
  | "ontology:edit"
  | "data:enter"
  | "ontology:read"
  | "analysis"
  | "ops"
  | "admin:members"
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

export const SCREENS: { href: string; label: string; cap: Capability }[] = [
  { href: "/search", label: "検索", cap: "ontology:read" },
  { href: "/sources", label: "データ取り込み", cap: "data:raw" },
  { href: "/connections", label: "外部データ接続", cap: "data:raw" },
  { href: "/datasets", label: "データセット", cap: "data:raw" },
  { href: "/pipelines", label: "パイプライン", cap: "data:raw" },
  { href: "/ontology", label: "オントロジー", cap: "ontology:read" },
  { href: "/analysis", label: "分析ボード", cap: "analysis" },
  { href: "/dashboard", label: "業務システム", cap: "ontology:read" },
  { href: "/lineage", label: "データ来歴", cap: "ontology:read" },
  { href: "/branching", label: "ブランチ管理", cap: "ops" },
  { href: "/ci", label: "CI / CD", cap: "ops" },
  { href: "/issues", label: "issue管理", cap: "issues" },
  { href: "/repository", label: "リポジトリ", cap: "ops" },
  { href: "/backups", label: "バックアップ", cap: "ops" },
  { href: "/accounts", label: "アカウント管理", cap: "admin:members" },
  { href: "/access", label: "アクセス管理", cap: "admin:members" },
];
