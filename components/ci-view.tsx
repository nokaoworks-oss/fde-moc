"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, XCircle, RefreshCw, Loader2, AlertTriangle, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ChecksPanel } from "@/components/checks-panel";

type CIIssue = { message: string; cause?: string; fix?: string };
type CheckResult = { name: string; ok: boolean; detail: string; issues?: CIIssue[]; ms?: number };
type Report = { results: CheckResult[]; ok: boolean };

/**
 * 検証（CI）パネル。データや機能（defs）を足したら実行し、
 * デプロイ可否（参照整合性）・取込マッピング・検索性能をまとめて確認する。
 */
export function CiView() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(true);

  async function run() {
    setBusy(true);
    try {
      setReport(await (await fetch("/api/ci")).json());
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    fetch("/api/ci")
      .then((r) => r.json())
      .then((d) => active && setReport(d))
      .finally(() => active && setBusy(false));
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight">検証（CI / CD）</h1>
        <Button size="sm" onClick={run} disabled={busy} className="shrink-0">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          再検証
        </Button>
      </div>

      {report && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm font-medium ${
            report.ok ? "border-primary/50 text-primary" : "border-destructive/50 text-destructive"
          }`}
        >
          {report.ok ? "✓ すべての検証に合格（デプロイ可能）" : "✗ 検証に失敗（修正が必要）"}
        </div>
      )}

      <div className="space-y-3">
        {report?.results.map((r) => (
          <Card key={r.name}>
            <CardContent className="py-4 flex items-start gap-3">
              {r.ok ? (
                <CheckCircle2 className="size-5 text-primary shrink-0 mt-0.5" />
              ) : (
                <XCircle className="size-5 text-destructive shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{r.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{r.detail}</div>
                {r.issues && r.issues.length > 0 && (
                  <ul className="mt-2 space-y-2">
                    {r.issues.map((issue, i) => (
                      <li
                        key={i}
                        className="rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs"
                      >
                        <div className="flex items-start gap-2 font-medium text-destructive">
                          <XCircle className="size-3.5 shrink-0 mt-0.5" />
                          <span className="break-words">{issue.message}</span>
                        </div>
                        {issue.cause && (
                          <div className="mt-1.5 ml-5.5 flex items-start gap-1.5 text-muted-foreground">
                            <AlertTriangle className="size-3 shrink-0 mt-0.5" />
                            <span>原因: {issue.cause}</span>
                          </div>
                        )}
                        {issue.fix && (
                          <div className="mt-1 ml-5.5 flex items-start gap-1.5 text-foreground/80">
                            <Wrench className="size-3 shrink-0 mt-0.5" />
                            <span>対処: {issue.fix}</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
        {!report && <div className="text-sm text-muted-foreground">検証中…</div>}
      </div>

      {/* 上の検証は「仕組みが壊れていないか」。こちらは「入っている値が妥当か」。 */}
      <ChecksPanel />
    </div>
  );
}
