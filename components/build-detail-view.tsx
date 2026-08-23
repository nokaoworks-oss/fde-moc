"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, GitBranch, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StatusBadge } from "@/components/builds-view";

type Stage = { name: string; startedAt: string; finishedAt?: string };
type Ds = { id: string; name: string; status: "succeeded" | "failed"; ms: number; rowCount: number; startedAt: string };
type Build = {
  id: string;
  target: string;
  targetName: string;
  branch: string;
  executor: string;
  status: "running" | "succeeded" | "failed" | "canceled";
  startedAt: string;
  finishedAt?: string;
  ms: number;
  stages: Stage[];
  datasets: Ds[];
  log: string[];
  error?: string;
};

const STAGE_COLORS = ["#4a90d9", "#e8913d", "#3da35d", "#4a90d9", "#8a63d2"];
const fmtTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "--";
const fmtMs = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

export function BuildDetailView({ id }: { id: string }) {
  const [build, setBuild] = useState<Build | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    fetch(`/api/builds/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setBuild)
      .catch(() => setNotFound(true));
  }, [id]);

  if (notFound) return <div className="text-sm text-muted-foreground">ビルドが見つかりません。</div>;
  if (!build) return <div className="text-sm text-muted-foreground">読込中…</div>;

  const t0 = new Date(build.startedAt).getTime();
  const total = Math.max(build.ms, 1);

  return (
    <div className="space-y-4">
      {/* パンくず＋アクション */}
      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex items-center gap-1 text-sm">
          <Link href="/builds" className="text-muted-foreground hover:text-foreground">ビルド</Link>
          <ChevronRight className="size-3.5 text-muted-foreground" />
          <span className="font-medium">{build.targetName} の Build</span>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/lineage" className="text-sm text-primary underline underline-offset-2">データフローを見る</Link>
          <StatusBadge status={build.status} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        {/* Build 情報 */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Build 情報</CardTitle></CardHeader>
          <CardContent className="text-sm">
            <dl className="space-y-2">
              <Row k="ステータス"><StatusBadge status={build.status} /></Row>
              <Row k="実行時間">{fmtMs(build.ms)}</Row>
              <Row k="開始時間">{fmtTime(build.startedAt)}</Row>
              <Row k="完了時間">{fmtTime(build.finishedAt)}</Row>
              <Row k="実行者">{build.executor}</Row>
              <Row k="ブランチ">
                <Badge variant="secondary" className="text-[10px] gap-1 font-normal">
                  <GitBranch className="size-3" />{build.branch}
                </Badge>
              </Row>
              <Row k="進行状況">
                {build.datasets.length} 件のうち {build.datasets.filter((d) => d.status === "succeeded").length} 件が成功
              </Row>
              <Row k="ビルドID">
                <span className="inline-flex items-center gap-1 font-mono text-xs">
                  {build.id}
                  <button onClick={() => navigator.clipboard?.writeText(build.id)} className="text-muted-foreground hover:text-foreground" title="コピー">
                    <Copy className="size-3" />
                  </button>
                </span>
              </Row>
            </dl>
          </CardContent>
        </Card>

        {/* 進行状況（ガント）＋データセット */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Build の進行状況（ガントチャート）</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {/* ステージ凡例 */}
              <div className="flex flex-wrap gap-3 text-[11px]">
                {build.stages.map((s, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5">
                    <span className="inline-block size-2.5 rounded-sm" style={{ background: STAGE_COLORS[i % STAGE_COLORS.length] }} />
                    {s.name}
                  </span>
                ))}
              </div>
              {/* タイムライン */}
              <div className="relative h-7 rounded bg-muted/50 overflow-hidden">
                {build.stages.map((s, i) => {
                  const start = new Date(s.startedAt).getTime() - t0;
                  const endMs = s.finishedAt ? new Date(s.finishedAt).getTime() : new Date(s.startedAt).getTime();
                  const dur = Math.max(endMs - new Date(s.startedAt).getTime(), 0);
                  const left = (start / total) * 100;
                  const width = Math.max((dur / total) * 100, 1.5);
                  return (
                    <div
                      key={i}
                      className="absolute top-0 h-full"
                      style={{ left: `${left}%`, width: `${width}%`, background: STAGE_COLORS[i % STAGE_COLORS.length] }}
                      title={`${s.name}: ${fmtMs(dur)}`}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>{fmtTime(build.startedAt)}</span>
                <span>全体 {fmtMs(build.ms)}</span>
                <span>{fmtTime(build.finishedAt)}</span>
              </div>
            </CardContent>
          </Card>

          {/* データセット別の結果 */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">再構築されたデータセット</CardTitle></CardHeader>
            <CardContent>
              {build.datasets.length === 0 ? (
                <p className="text-sm text-muted-foreground">再構築対象の派生はありませんでした。</p>
              ) : (
                <div className="rounded-lg border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">データセット</TableHead>
                        <TableHead className="text-xs">実行開始時</TableHead>
                        <TableHead className="text-xs">実行時間</TableHead>
                        <TableHead className="text-xs">行数</TableHead>
                        <TableHead className="text-xs">ステータス</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {build.datasets.map((d, i) => (
                        <TableRow key={i}>
                          <TableCell className="text-sm">{d.name}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{fmtTime(d.startedAt)}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{fmtMs(d.ms)}</TableCell>
                          <TableCell className="text-sm text-muted-foreground tabular-nums">{d.rowCount.toLocaleString()}</TableCell>
                          <TableCell><StatusBadge status={d.status} /></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* コンソール・ログ */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">コンソール・ログ</CardTitle></CardHeader>
            <CardContent>
              {build.error && (
                <div className="mb-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {build.error}
                </div>
              )}
              <pre className="rounded-md bg-muted/50 p-3 text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap font-mono">
                {build.log.join("\n")}
              </pre>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[80px_1fr] items-center gap-2">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}
