"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Cloud, HardDriveDownload, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StyledSelect } from "@/components/ui/styled-select";
import { Badge } from "@/components/ui/badge";
import { IssueButton } from "@/components/issue-button";

/**
 * 提供（DELIVER）。**出す経路を 1 か所に集める。**
 *
 * 出し方は 2 通りある。
 *   - その場でファイルを落とす（人が受け取る。相手の仕組みは要らない）
 *   - 接続で送る（機械が受け取る。API も、共有フォルダへの書き出しも同じ接続）
 *
 * 分けてあるのは受け手が違うから。人が 1 回欲しいだけなのに接続を定義させると、
 * 使い捨ての設定が defs に溜まる。
 *
 * 書き出しは `/api/export`（既存の唯一の入口）をそのまま使う。
 * ここに別経路を作らない ―― 形式が増えたときに直す場所が 2 つになる。
 */

type Opt = { id: string; label: string };
type TypeOpt = { type: string; label: string };
type Outbound = { id: string; label: string; kind: "rest" | "file"; auto: boolean };

const FORMATS = [
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "Excel" },
  { value: "md", label: "Markdown" },
];

export function DeliverView({
  datasets,
  types,
  dashboards,
  outbound,
}: {
  datasets: Opt[];
  types: TypeOpt[];
  dashboards: Opt[];
  outbound: Outbound[];
}) {
  const [target, setTarget] = useState("");
  const [format, setFormat] = useState("csv");

  // 「何を」は 1 つの選択にまとめる。対象の種類と id を 1 本の値で持つと、
  // 種類を切り替えたときに id だけ古いまま残る事故が起きない
  const choices = [
    ...datasets.map((d) => ({ value: `dataset:${d.id}`, label: `データセット: ${d.label}` })),
    ...types.map((t) => ({ value: `type:${t.type}`, label: `オントロジー: ${t.label}` })),
    ...dashboards.map((d) => ({ value: `dashboard:${d.id}`, label: `ダッシュボード: ${d.label}` })),
  ];

  const href = (() => {
    const [kind, id] = target.split(/:(.+)/);
    if (!kind || !id) return "";
    return `/api/export?${kind}=${encodeURIComponent(id)}&format=${format}`;
  })();

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">提供</h1>
        <IssueButton target="提供" />
      </div>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-2">
          <HardDriveDownload className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">ファイルを書き出す</h2>
          <span className="text-xs text-muted-foreground">人が受け取る。1 回だけの受け渡し</span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">何を</span>
            <StyledSelect
              value={target}
              onChange={setTarget}
              className="min-w-72"
              options={[["", "（対象を選ぶ）"], ...choices.map((c) => [c.value, c.label] as [string, string])]}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">形式</span>
            <StyledSelect
              value={format}
              onChange={setFormat}
              options={FORMATS.map((f) => [f.value, f.label] as [string, string])}
            />
          </label>
          <Button asChild size="sm" disabled={!href}>
            <a href={href || "#"} aria-disabled={!href}>
              <Download className="size-4" />
              書き出す
            </a>
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-2">
          <Cloud className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">接続で送る</h2>
          <span className="text-xs text-muted-foreground">
            機械が受け取る。API も共有フォルダへの書き出しも、同じ接続の送信側
          </span>
        </div>
        {outbound.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            送信側を持つ接続はまだありません。
            <Link href="/connections" className="ml-1 underline underline-offset-2">
              外部データ接続
            </Link>
            で追加します。
          </p>
        ) : (
          <ul className="space-y-1.5">
            {outbound.map((o) => (
              <li
                key={o.id}
                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm">{o.label}</span>
                  <Badge variant="outline" className="shrink-0">
                    {o.kind === "file" ? "ファイル書き出し" : "API 送信"}
                  </Badge>
                  {o.auto && (
                    <Badge variant="secondary" className="shrink-0">
                      更新時に自動送信
                    </Badge>
                  )}
                </span>
                <Link
                  href="/connections"
                  className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:underline"
                >
                  設定 <ExternalLink className="inline size-3" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
