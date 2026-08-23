"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, GitBranch, Check, X, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useCurrentBranch } from "@/lib/use-branch";

type Status = { branch: string; ok: boolean; passed: number; failed: number };

/**
 * データリネージのトップパネル: パンくず（どのリネージを見ているか）・
 * Gitブランチ（defs＝Gitの真実の現在地）・ビルド/検証の合否（/ci への入口）。
 */
export function LineageTopbar() {
  const [status, setStatus] = useState<Status | null>(null);
  const branch = useCurrentBranch();

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-2">
      {/* パンくず */}
      <nav className="flex items-center gap-1 text-sm">
        <Link href="/datasets" className="text-muted-foreground hover:text-foreground">
          Datasource
        </Link>
        <ChevronRight className="size-3.5 text-muted-foreground" />
        <span className="font-medium">データリネージ_{branch}</span>
      </nav>

      <div className="ml-auto flex items-center gap-2">
        {/* 現在のブランチ（全アプリ横断の作業空間。右上の切替と連動） */}
        <Badge variant="secondary" className="gap-1 font-normal">
          <GitBranch className="size-3" />
          {branch}
        </Badge>

        {/* 検証（CI/CD）の合否: クリックで検証画面へ */}
        <Link href="/ci">
          <Badge
            variant="secondary"
            className={
              "gap-1.5 font-normal cursor-pointer hover:opacity-80 " +
              (status && !status.ok ? "text-destructive" : "")
            }
          >
            <ShieldCheck className="size-3" />
            {status ? (
              <>
                <span className="inline-flex items-center gap-0.5">
                  <Check className="size-3" />
                  {status.passed}
                </span>
                {status.failed > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    <X className="size-3" />
                    {status.failed}
                  </span>
                )}
              </>
            ) : (
              "検証中…"
            )}
          </Badge>
        </Link>
      </div>
    </div>
  );
}
