"use client";

import { useEffect, useState } from "react";
import { CircleDot, CheckCircle2, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckHitsPanel } from "@/components/check-hits";

type Issue = {
  id: string;
  title: string;
  body: string;
  status: "open" | "closed";
  target: string;
  createdAt: string;
};

/**
 * アプリ内 issue（チケット）管理。データ・定義の保守作業を追跡する。
 * 対象（target）にデータセット/オブジェクト型/パイプラインの参照を書ける。
 */
export function IssuesView() {
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const d = await (await fetch("/api/issues")).json();
    setIssues(d.issues ?? []);
  }
  useEffect(() => {
    fetch("/api/issues")
      .then((r) => r.json())
      .then((d) => setIssues(d.issues ?? []))
      .catch(() => setIssues([]));
  }, []);

  async function create() {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim() || undefined,
          target: target.trim() || undefined,
        }),
      });
      setTitle("");
      setBody("");
      setTarget("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggle(issue: Issue) {
    await fetch("/api/issues", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: issue.id, status: issue.status === "open" ? "closed" : "open" }),
    });
    await load();
  }

  if (!issues) return <div className="text-sm text-muted-foreground">読込中…</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">issue管理</h1>
        <p className="text-sm text-muted-foreground mt-1">
          データ・定義の保守作業をチケットで追跡します（対象例: dataset:ds_xxx / object:sale / pipeline:pl_xxx）。
        </p>
      </div>

      {/* データの妥当性検証の結果。課題の置き場をここ 1 つにするため、ダッシュボードには詳細を出さない */}
      <CheckHitsPanel />

      {/* 作成フォーム */}
      <Card>
        <CardContent className="pt-6 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span className="text-muted-foreground text-xs">タイトル</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例: 取り込んだデータの日付欠損を直す" />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-muted-foreground text-xs">対象（任意）</span>
              <Input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="dataset:ds_xxx など" />
            </label>
          </div>
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground text-xs">詳細（任意）</span>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={2}
              className="rounded-md border bg-background px-3 py-2 text-sm"
            />
          </label>
          <Button size="sm" onClick={create} disabled={busy || !title.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            issue を作成
          </Button>
        </CardContent>
      </Card>

      {/* 一覧 */}
      {issues.length === 0 ? (
        <p className="text-sm text-muted-foreground">issue はありません。</p>
      ) : (
        <div className="space-y-2">
          {issues.map((i) => (
            <Card key={i.id}>
              <CardContent className="py-3 flex items-start gap-3">
                <button
                  onClick={() => toggle(i)}
                  className={i.status === "open" ? "text-primary" : "text-muted-foreground"}
                  aria-label={i.status === "open" ? "クローズする" : "再オープンする"}
                  title={i.status === "open" ? "クローズする" : "再オープンする"}
                >
                  {i.status === "open" ? <CircleDot className="size-4" /> : <CheckCircle2 className="size-4" />}
                </button>
                <div className="flex-1 min-w-0">
                  <div className={"text-sm " + (i.status === "closed" ? "line-through text-muted-foreground" : "")}>
                    {i.title}
                  </div>
                  {i.body && <p className="text-xs text-muted-foreground mt-0.5">{i.body}</p>}
                </div>
                {i.target && (
                  <Badge variant="secondary" className="text-[10px] shrink-0">{i.target}</Badge>
                )}
                <span className="text-[10px] text-muted-foreground shrink-0">
                  {i.createdAt.slice(0, 10)}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
