"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  Database,
  Network,
  Sparkles,
  BarChart3,
  GitBranch,
  Search,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const NAV = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/sources", label: "取込", icon: Database },
  { href: "/ontology", label: "オントロジー", icon: Network },
  { href: "/ai", label: "AI構造化", icon: Sparkles },
  { href: "/dashboard", label: "ダッシュボード", icon: BarChart3 },
  { href: "/lineage", label: "データ系譜", icon: GitBranch },
];

type Hit = { type: string; typeLabel: string; id: string; title: string };

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [booting, setBooting] = useState(false);

  async function runSearch(value: string) {
    setQ(value);
    if (value.trim().length < 1) return setHits([]);
    const res = await fetch(`/api/search?q=${encodeURIComponent(value)}`);
    const data = await res.json();
    setHits(data.results ?? []);
  }

  async function bootstrap() {
    setBooting(true);
    try {
      await fetch("/api/bootstrap", { method: "POST" });
      router.refresh();
    } finally {
      setBooting(false);
    }
  }

  return (
    <div className="flex min-h-screen">
      {/* サイドバー */}
      <aside className="w-60 shrink-0 border-r bg-sidebar flex flex-col">
        <div className="px-5 py-5 border-b">
          <div className="text-sm font-semibold tracking-tight">防災 Ontology</div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            平時に使い、有事に活きる
          </div>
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
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-sidebar-accent text-foreground font-medium"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <item.icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-3 border-t text-[11px] text-muted-foreground flex items-center gap-1.5">
          <ShieldAlert className="size-3.5" />
          合成データ（デモ用）
        </div>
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
          <div className="ml-auto">
            <Button onClick={bootstrap} disabled={booting} size="sm">
              {booting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                "取込を実行"
              )}
            </Button>
          </div>
        </header>
        <main className="flex-1 p-6 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
