"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkPending } from "@/components/link-pending";
import { SCREENS, type Capability } from "@/lib/accounts/capabilities";
import {
  Home,
  Database,
  Plug,
  Table2,
  Workflow,
  Network,
  Compass,
  BarChart3,
  GitBranch,
  GitFork,
  ShieldCheck,
  UserCog,
  KeyRound,
  type LucideIcon,
  CircleDot,
  FolderTree,
  Archive,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BranchSwitcher } from "@/components/branch-switcher";
import { UserSwitcher } from "@/components/user-switcher";

/**
 * 並びと見出しはここ、**開けるかどうかは `lib/accounts/capabilities.ts`**。
 * 判定を 2 か所に書くと、画面には出ないのに API は通る（逆もある）形になる。
 */
const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/search", label: "検索", icon: Search },
  { href: "/sources", label: "データ取り込み", icon: Database },
  { href: "/connections", label: "外部データ接続", icon: Plug },
  { href: "/datasets", label: "データセット", icon: Table2 },
  { href: "/pipelines", label: "パイプライン", icon: Workflow },
  { href: "/ontology", label: "オントロジー", icon: Network },
  { href: "/analysis", label: "分析ボード", icon: Compass },
  { href: "/dashboard", label: "業務アプリ", icon: BarChart3 },
  { href: "/lineage", label: "データ来歴", icon: GitBranch },
  { href: "/branching", label: "ブランチ管理", icon: GitFork },
  { href: "/ci", label: "CI / CD", icon: ShieldCheck },
  { href: "/issues", label: "issue管理", icon: CircleDot },
  { href: "/repository", label: "リポジトリ", icon: FolderTree },
  { href: "/backups", label: "バックアップ", icon: Archive },
  { href: "/accounts", label: "アカウント管理", icon: UserCog },
  { href: "/access", label: "アクセス管理", icon: KeyRound },
];

/**
 * 開発サーバー（`next dev`）で動いているときは、サイドバーを赤にする。
 * 本番と見分けがつかないと、開発のデータを本番のつもりで触る。
 * 色の定義（トークン）だけを差し替えるので、背景・選択中・罫線が揃って赤くなり、
 * 既存の `bg-sidebar` などをそのまま使える。本番ビルドでは `NODE_ENV` が
 * production に置き換わるので、この分岐ごと消える（現行の色のまま）。
 */
const DEV_SIDEBAR =
  process.env.NODE_ENV === "development"
    ? "[--sidebar:#fde4e4] [--sidebar-accent:#f8c8c8] [--sidebar-border:#f0a8a8] " +
      "dark:[--sidebar:#4a1d24] dark:[--sidebar-accent:#6b2a33] dark:[--sidebar-border:#7f3540]"
    : "";

export function AppShell({
  children,
  caps,
}: {
  children: React.ReactNode;
  /** いまの人が開ける画面（役割＋所属・個人への付与をまとめたもの）。 */
  caps: readonly Capability[];
}) {
  // 開けない画面はナビに出さない。出しておいて押したら断る形にすると、
  // 「壊れている」のか「権限が無い」のかが分からない
  const nav = NAV.filter((i) => {
    const screen = SCREENS.find((s) => s.href === i.href);
    return !screen || caps.includes(screen.cap);
  });
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex min-h-screen">
      {/* サイドバー（折りたたみ可能） */}
      <aside
        className={cn(
          // 画面の高さに固定する（sticky + h-screen）。下部に利用者・ブランチを置くので、
          // 長い画面をスクロールしても下端に見え続ける。z は、表の見出し（z-10）や
          // 画面内のメニューより前に出すため（ここから開く一覧が隠れない）
          "sticky top-0 z-30 h-screen shrink-0 self-start border-r bg-sidebar flex flex-col transition-[width] duration-200",
          DEV_SIDEBAR,
          collapsed ? "w-14" : "w-48",
        )}
      >
        <div
          className={cn(
            "py-5 border-b flex items-center",
            collapsed ? "justify-center px-0" : "justify-between px-4",
          )}
        >
          {!collapsed && (
            <div className="text-sm font-semibold tracking-tight">Connect</div>
          )}
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="text-muted-foreground hover:text-foreground"
            aria-label={collapsed ? "サイドバーを開く" : "サイドバーを折りたたむ"}
            title={collapsed ? "開く" : "折りたたむ"}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {nav.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md py-1.5 text-sm transition-colors",
                  collapsed ? "justify-center px-0" : "px-2.5",
                  active
                    ? "bg-sidebar-accent text-foreground font-medium"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                {!collapsed && (
                  <>
                    {item.label}
                    <LinkPending className="ml-auto" />
                  </>
                )}
              </Link>
            );
          })}
        </nav>
        {/* いまの利用者と作業空間（ブランチ）。以前は画面上部の帯にあった */}
        <div className="space-y-1.5 border-t p-2">
          <UserSwitcher compact={collapsed} />
          <BranchSwitcher compact={collapsed} />
        </div>
      </aside>

      {/* メイン */}
      <div className="flex-1 flex flex-col min-w-0">
        <main className="@container flex-1 overflow-auto p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
