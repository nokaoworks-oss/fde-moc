"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";
import { Badge } from "@/components/ui/badge";
import { CalendarClock, Loader2, Pause, Play, Trash2 } from "lucide-react";
import { generateId } from "@/lib/utils";

type Ds = { id: string; name: string; pipelineId?: string; viewId?: string };
type Run = { id: string; at: string; outcome: "succeeded" | "skipped" | "failed"; reason: string };
type Row = {
  def: { id: string; label: string; target: string; every: "hourly" | "daily" | "weekly"; paused: boolean };
  targetName: string;
  runs: Run[];
};

const EVERY: [string, string][] = [
  ["hourly", "1 時間ごと"],
  ["daily", "1 日ごと"],
  ["weekly", "1 週間ごと"],
];

/** 実行結果の見た目。**「無視」は失敗ではない** ので赤にしない。 */
const OUTCOME: Record<Run["outcome"], { label: string; cls: string }> = {
  succeeded: { label: "成功", cls: "text-foreground" },
  skipped: { label: "無視", cls: "text-muted-foreground" },
  failed: { label: "失敗", cls: "text-destructive" },
};

/**
 * スケジュール。対象を定期的に作り直す宣言を置き、実行は「今すぐ実行」で評価する。
 *
 * **時計は持たない。** 手元で動かす基盤なので、常駐の時計を置くと
 * 「アプリを閉じている間は動かない」を説明し続けることになる。
 */
export function SchedulesPanel({ datasets }: { datasets: Ds[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState("");
  const [every, setEvery] = useState("daily");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const d = await fetch("/api/schedules").then((r) => r.json()).catch(() => ({ schedules: [] }));
    setRows(d.schedules ?? []);
  }, []);
  useEffect(() => {
    // 直に呼ぶと「effect の中で同期的に setState」と見なされるので、非同期の中で置く
    (async () => {
      await load();
    })();
  }, [load]);

  // ビューは行を持たないので作り直す対象にできない
  const choices = datasets.filter((d) => !d.viewId);

  async function add() {
    setBusy("add");
    setError("");
    const res = await fetch("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        schedule: { id: generateId("sc"), label: label.trim(), target, every, paused: false },
      }),
    });
    setBusy("");
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "保存に失敗しました");
      return;
    }
    setLabel("");
    setTarget("");
    await load();
  }

  async function togglePause(r: Row) {
    setBusy(r.def.id);
    await fetch("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schedule: { ...r.def, paused: !r.def.paused } }),
    });
    setBusy("");
    await load();
  }

  async function runNow(r: Row) {
    setBusy(r.def.id);
    await fetch(`/api/schedules/${r.def.id}/run`, { method: "POST" }).catch(() => null);
    setBusy("");
    await load();
  }

  async function remove(r: Row) {
    setBusy(r.def.id);
    await fetch(`/api/schedules/${r.def.id}`, { method: "DELETE" });
    setBusy("");
    await load();
  }

  return (
    <Card className="overflow-hidden py-0 gap-0">
      <div className="flex items-center gap-1.5 border-b bg-muted/40 px-3 py-1.5">
        <CalendarClock className="size-3.5 text-muted-foreground" />
        <span className="text-[11px] font-medium tracking-wider text-muted-foreground">
          スケジュール
        </span>
        <span className="ml-auto text-[10px] text-muted-foreground">
          上流が変わっていなければ「無視」になり、ビルドは起きません
        </span>
      </div>
      <CardContent className="py-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="スケジュール名"
            className="h-8 w-48"
          />
          <div className="w-56">
            <StyledSelect
              value={target}
              onChange={setTarget}
              options={[["", "（対象を選ぶ）"], ...choices.map((d) => [d.id, d.name] as [string, string])]}
            />
          </div>
          <div className="w-32">
            <StyledSelect value={every} onChange={setEvery} options={EVERY} />
          </div>
          <Button size="sm" onClick={add} disabled={!label.trim() || !target || busy === "add"}>
            {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : <CalendarClock className="size-4" />}
            追加
          </Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}

        {rows === null ? (
          <p className="text-xs text-muted-foreground">読み込み中…</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">スケジュールはまだありません。</p>
        ) : (
          <div className="rounded-md border divide-y">
            {rows.map((r) => (
              <div key={r.def.id} className="px-3 py-2 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{r.def.label}</span>
                  {r.def.paused && (
                    <Badge variant="secondary" className="text-[10px] px-1 py-0">
                      一時停止
                    </Badge>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {r.targetName} / {EVERY.find(([v]) => v === r.def.every)?.[1]}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    <Button size="sm" variant="outline" onClick={() => runNow(r)} disabled={busy === r.def.id}>
                      {busy === r.def.id ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                      今すぐ実行
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => togglePause(r)} disabled={busy === r.def.id}>
                      {r.def.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                      {r.def.paused ? "再開" : "停止"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(r)} disabled={busy === r.def.id}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
                {r.runs.length > 0 && (
                  <div className="space-y-0.5">
                    {r.runs.slice(0, 3).map((run) => (
                      <div key={run.id} className="flex items-center gap-2 text-[11px]">
                        <span className={OUTCOME[run.outcome].cls}>{OUTCOME[run.outcome].label}</span>
                        <span className="text-muted-foreground">
                          {new Date(run.at).toLocaleString("ja-JP")}
                        </span>
                        <span className="text-muted-foreground/70 truncate">{run.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
