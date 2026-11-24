"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Lightbulb,
  Database,
  Plug,
  Table2,
  Workflow,
  Network,
  Compass,
  BarChart3,
  GitBranch,
  GitFork,
  Hammer,
  ShieldCheck,
  CircleDot,
  FolderTree,
  Archive,
  MessageCircle,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { BranchSwitcher } from "@/components/branch-switcher";
import { UserSwitcher } from "@/components/user-switcher";

const NAV = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/requirements", label: "要件マップ", icon: Lightbulb },
  { href: "/line", label: "LINE 窓口", icon: MessageCircle },
  { href: "/sources", label: "データ取り込み", icon: Database },
  { href: "/connections", label: "データコネクション", icon: Plug },
  { href: "/datasets", label: "データセット", icon: Table2 },
  { href: "/pipelines", label: "パイプライン", icon: Workflow },
  { href: "/ontology", label: "オントロジー", icon: Network },
  { href: "/contour", label: "コンター（分析）", icon: Compass },
  // { href: "/ai", label: "AI構造化", icon: Sparkles },
  // { href: "/vision", label: "非構造化取り込み", icon: ScanText },
  { href: "/dashboard", label: "ワークショップ", icon: BarChart3 },
  { href: "/lineage", label: "データリネージ", icon: GitBranch },
  { href: "/branching", label: "ブランチ管理", icon: GitFork },
  { href: "/builds", label: "ビルド", icon: Hammer },
  { href: "/ci", label: "検証（CI/CD）", icon: ShieldCheck },
  { href: "/issues", label: "issue管理", icon: CircleDot },
  { href: "/repository", label: "リポジトリ", icon: FolderTree },
  { href: "/backups", label: "バックアップ", icon: Archive },
];

type Hit = { type: string; typeLabel: string; id: string; title: string };

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [collapsed, setCollapsed] = useState(false);

  async function runSearch(value: string) {
    setQ(value);
    if (value.trim().length < 1) return setHits([]);
    const res = await fetch(`/api/search?q=${encodeURIComponent(value)}`);
    const data = await res.json();
    setHits(data.results ?? []);
  }

  return (
    <div className="flex min-h-screen">
      {/* サイドバー（折りたたみ可能） */}
      <aside
        className={cn(
          "shrink-0 border-r bg-sidebar flex flex-col transition-[width] duration-200",
          collapsed ? "w-14" : "w-60",
        )}
      >
        <div
          className={cn(
            "py-5 border-b flex items-center",
            collapsed ? "justify-center px-0" : "justify-between px-5",
          )}
        >
          {!collapsed && (
            <div className="text-sm font-semibold tracking-tight">Ontology</div>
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
        <nav className="flex-1 p-3 space-y-1">
          {NAV.map((item) => {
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
                  "flex items-center gap-3 rounded-md py-2 text-sm transition-colors",
                  collapsed ? "justify-center px-0" : "px-3",
                  active
                    ? "bg-sidebar-accent text-foreground font-medium"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                {!collapsed && item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* メイン */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b flex items-center gap-4 px-6 sticky top-0 bg-background/80 backdrop-blur z-20">
          <div className="relative w-80 max-w-[40vw]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => runSearch(e.target.value)}
              placeholder="オブジェクトを横断検索…"
              className="pl-8 h-9"
            />
            {hits.length > 0 && (
              <div className="absolute mt-1 w-full rounded-md border bg-popover shadow-lg max-h-80 overflow-auto z-30">
                {hits.map((h) => (
                  <Link
                    key={`${h.type}:${h.id}`}
                    href={`/ontology/${h.type}/${h.id}`}
                    onClick={() => {
                      setHits([]);
                      setQ("");
                    }}
                    className="block px-3 py-2 text-sm hover:bg-accent"
                  >
                    <span className="text-muted-foreground text-xs mr-2">
                      {h.typeLabel}
                    </span>
                    {h.title}
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <UserSwitcher />
            <BranchSwitcher />
          </div>
        </header>
        <main className="flex-1 p-6 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
