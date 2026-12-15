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

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/search", label: "検索", icon: Search },
  { href: "/sources", label: "データ取り込み", icon: Database },
  { href: "/connections", label: "外部データ接続", icon: Plug },
  { href: "/datasets", label: "データセット", icon: Table2 },
  { href: "/pipelines", label: "パイプライン", icon: Workflow },
  { href: "/ontology", label: "オントロジー", icon: Network },
  { href: "/analysis", label: "分析ボード", icon: Compass },
  { href: "/dashboard", label: "業務システム", icon: BarChart3 },
  { href: "/lineage", label: "データ来歴", icon: GitBranch },
  { href: "/branching", label: "ブランチ管理", icon: GitFork },
  { href: "/ci", label: "CI / CD", icon: ShieldCheck },
  { href: "/issues", label: "issue管理", icon: CircleDot },
  { href: "/repository", label: "リポジトリ", icon: FolderTree },
  { href: "/backups", label: "バックアップ", icon: Archive },
  { href: "/accounts", label: "アカウント管理", icon: UserCog },
  { href: "/access", label: "アクセス管理", icon: KeyRound },
];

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
  caps: readonly Capability[];
}) {
  const nav = NAV.filter((i) => {
    const screen = SCREENS.find((s) => s.href === i.href);
    return !screen || caps.includes(screen.cap);
  });
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex min-h-screen">
      {}
      <aside
        className={cn(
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
            <div className="text-sm font-semibold tracking-tight">moc</div>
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
        {}
        <div className="space-y-1.5 border-t p-2">
          <UserSwitcher compact={collapsed} />
          <BranchSwitcher compact={collapsed} />
        </div>
      </aside>

      {}
      <div className="flex-1 flex flex-col min-w-0">
        <main className="@container flex-1 overflow-auto p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
