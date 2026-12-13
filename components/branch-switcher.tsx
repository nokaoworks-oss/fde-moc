"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GitBranch, Check, Plus, ChevronDown } from "lucide-react";
import { switchBranch, useCurrentBranch } from "@/lib/use-branch";

type Branch = { name: string; status: "active" | "inactive" };

/**
 * トップ共通のブランチ切替。全アプリで共有する「現在の作業空間」を選ぶ。
 * 選択は cookie に保持し、画面を更新して各アプリに反映する。
 *
 * サイドバーの下部に置く。`compact` はサイドバーをたたんだとき（アイコンだけ）。
 * 一覧はボタンの上へ開く（下端にあるので、下へ開くと画面の外に出る）。
 */
export function BranchSwitcher({ compact = false }: { compact?: boolean }) {
  const current = useCurrentBranch();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch("/api/branches")
      .then((r) => r.json())
      .then((d) => setBranches(d.branches ?? []))
      .catch(() => setBranches([]));
  }, []);

  function pick(name: string) {
    setOpen(false);
    switchBranch(name);
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={
          "flex w-full items-center gap-1.5 rounded-md border h-9 text-sm hover:bg-sidebar-accent/60 " +
          (compact ? "justify-center px-0" : "px-2.5")
        }
        title={compact ? `ブランチ: ${current}` : "ブランチ（作業空間）を切替"}
      >
        <GitBranch className="size-4 shrink-0 text-muted-foreground" />
        {!compact && (
          <>
            <span className="flex-1 truncate text-left font-medium">{current}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-0 z-40 mb-1 w-64 rounded-md border bg-popover shadow-lg py-1">
            <div className="px-3 py-1 text-[10px] text-muted-foreground">ブランチ（作業空間）を切替</div>
            <div className="max-h-64 overflow-auto">
              {branches.map((b) => (
                <button
                  key={b.name}
                  onClick={() => pick(b.name)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent"
                >
                  <Check className={"size-3.5 " + (b.name === current ? "opacity-100" : "opacity-0")} />
                  <GitBranch className="size-3.5 text-muted-foreground" />
                  <span className="flex-1 text-left truncate">{b.name}</span>
                  {b.status === "inactive" && (
                    <span className="text-[10px] text-muted-foreground">非アクティブ</span>
                  )}
                </button>
              ))}
            </div>
            <Link
              href="/branching"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-1.5 text-sm text-primary border-t mt-1 hover:bg-accent"
            >
              <Plus className="size-3.5" /> ブランチ管理を開く
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
