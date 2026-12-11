"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Hammer, Loader2, CheckCircle2, XCircle, CircleDot, GitBranch } from "lucide-react";
import { SchedulesPanel } from "@/components/schedules-panel";
import { HealthPanel } from "@/components/health-panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Build = {
  id: string;
  targetName: string;
  branch: string;
  executor: string;
  status: "running" | "succeeded" | "failed" | "canceled";
  startedAt: string;
  ms: number;
};
type Ds = { id: string; name: string; pipelineId?: string };

const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
};
const fmtMs = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

export function StatusBadge({ status }: { status: Build["status"] }) {
  const map = {
    running: { icon: Loader2, label: "実行中", cls: "text-primary", spin: true },
    succeeded: { icon: CheckCircle2, label: "成功", cls: "text-primary", spin: false },
    failed: { icon: XCircle, label: "失敗", cls: "text-destructive", spin: false },
    canceled: { icon: CircleDot, label: "キャンセル", cls: "text-muted-foreground", spin: false },
  }[status];
  const Icon = map.icon;
  return (
    <span className={"inline-flex items-center gap-1.5 text-xs " + map.cls}>
      <Icon className={"size-3.5 " + (map.spin ? "animate-spin" : "")} />
      {map.label}
    </span>
  );
}

/**
 * ビルド一覧（CI/CD Build）。ビルド＝対象データセットのパイプライン再計算。
 * 「ビルドを実行」で対象を選んで走らせ、履歴（誰が・いつ・状態・所要）を残す。
 */
export function BuildsView() {
  const router = useRouter();
  const [builds, setBuilds] = useState<Build[] | null>(null);
  const [datasets, setDatasets] = useState<Ds[]>([]);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/builds")
      .then((r) => r.json())
      .then((d) => setBuilds(d.builds ?? []))
      .catch(() => setBuilds([]));
    fetch("/api/datasets")
      .then((r) => r.json())
      .then((d) => setDatasets(d.datasets ?? []))
      .catch(() => setDatasets([]));
  }, []);

  async function run() {
    if (!target) return;
    setBusy(true);
    try {
      const res = await fetch("/api/builds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      });
      const data = await res.json();
      if (data.ok) router.push(`/builds/${data.build.id}`);
    } finally {
      setBusy(false);
    }
  }

  if (!builds) return <div className="text-sm text-muted-foreground">読込中…</div>;

  return (
    <div className="space-y-5">
      {/* 実行フォーム */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium mr-1">ビルド対象</span>
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm min-w-56"
        >
          <option value="">（データセットを選択）</option>
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.pipelineId ? "（派生）" : "（取込元）"}
            </option>
          ))}
        </select>
        <Button size="sm" onClick={run} disabled={busy || !target}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Hammer className="size-4" />}
          ビルドを実行
        </Button>
        <span className="text-xs text-muted-foreground">
          対象と、それに依存する派生データセット/オントロジーを再構築します。
        </span>
      </div>

      <SchedulesPanel datasets={datasets} />

      <HealthPanel datasets={datasets} />

      {builds.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Hammer className="size-8 mx-auto mb-3 opacity-40" />
            ビルド履歴がありません。対象を選んで「ビルドを実行」してください。
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">データセット</TableHead>
                <TableHead className="text-xs">ステータス</TableHead>
                <TableHead className="text-xs">実行者</TableHead>
                <TableHead className="text-xs">ブランチ</TableHead>
                <TableHead className="text-xs">開始時間</TableHead>
                <TableHead className="text-xs">実行時間</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {builds.map((b) => (
                <TableRow key={b.id} className="cursor-pointer hover:bg-accent/40" onClick={() => router.push(`/builds/${b.id}`)}>
                  <TableCell className="text-sm">
                    <Link href={`/builds/${b.id}`} className="hover:text-primary" onClick={(e) => e.stopPropagation()}>
                      {b.targetName}
                    </Link>
                  </TableCell>
                  <TableCell><StatusBadge status={b.status} /></TableCell>
                  <TableCell className="text-sm text-muted-foreground">{b.executor}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="text-[10px] gap-1 font-normal">
                      <GitBranch className="size-3" />{b.branch}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{fmtTime(b.startedAt)}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{fmtMs(b.ms)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
