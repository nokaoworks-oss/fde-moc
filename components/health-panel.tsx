"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";
import { HeartPulse, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { generateId } from "@/lib/utils";

type Ds = { id: string; name: string; viewId?: string };
type Level = "ok" | "warn" | "fail";
type Finding = { kind: string; level: Level; message: string };
type Row = {
  def: { id: string; label: string; target: string; rules: { kind: string }[] };
  targetName: string;
  missing: boolean;
  level: Level;
  findings: Finding[];
};

const RULE_LABEL: Record<string, string> = {
  lastBuild: "直近のビルド",
  buildDuration: "所要時間",
  freshness: "鮮度",
  upToDate: "上流への追従",
};

const LEVEL: Record<Level, { label: string; dot: string; text: string }> = {
  ok: { label: "問題なし", dot: "bg-chart-4", text: "text-muted-foreground" },
  warn: { label: "確認", dot: "bg-chart-3", text: "text-foreground" },
  fail: { label: "要対応", dot: "bg-destructive", text: "text-destructive" },
};

/**
 * 健全性チェック。パイプラインの状態（ビルド成否・所要時間・鮮度・上流への追従）を見る。
 *
 * **挙げるだけで、直さない。** 作り直すかどうかは人が決める ――
 * システムが勝手に辻褄を合わせにいくと、その結果を誰も検証しなくなる。
 */
export function HealthPanel({ datasets }: { datasets: Ds[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState("");
  const [maxAgeHours, setMaxAgeHours] = useState("24");
  const [maxMs, setMaxMs] = useState("30000");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const d = await fetch("/api/health").then((r) => r.json()).catch(() => ({ checks: [] }));
    setRows(d.checks ?? []);
  }, []);
  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function add() {
    setBusy("add");
    setError("");
    const res = await fetch("/api/health", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        check: {
          id: generateId("hc"),
          label: label.trim(),
          target,
          // 4 つ全部を既定で入れる。何を見ていないかを選ばせる前に、
          // まず「何が見られるか」を見せたほうが早い。
          rules: [
            { kind: "lastBuild" },
            { kind: "buildDuration", maxMs: Number(maxMs) || 30000 },
            { kind: "freshness", maxAgeHours: Number(maxAgeHours) || 24 },
            { kind: "upToDate" },
          ],
        },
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

  async function remove(id: string) {
    setBusy(id);
    await fetch(`/api/health/${id}`, { method: "DELETE" });
    setBusy("");
    await load();
  }

  const choices = datasets.filter((d) => !d.viewId);

  return (
    <Card className="overflow-hidden py-0 gap-0">
      <div className="flex items-center gap-1.5 border-b bg-muted/40 px-3 py-1.5">
        <HeartPulse className="size-3.5 text-muted-foreground" />
        <span className="text-[11px] font-medium tracking-wider text-muted-foreground">
          健全性チェック
        </span>
        <span className="ml-auto text-[10px] text-muted-foreground">
          挙げるだけで、直しはしません
        </span>
        <button
          onClick={() => load()}
          title="いまの状態で評価し直す"
          className="ml-2 text-muted-foreground hover:text-foreground"
        >
          <RefreshCw className="size-3.5" />
        </button>
      </div>
      <CardContent className="py-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="チェック名"
            className="h-8 w-40"
          />
          <div className="w-52">
            <StyledSelect
              value={target}
              onChange={setTarget}
              options={[["", "（対象を選ぶ）"], ...choices.map((d) => [d.id, d.name] as [string, string])]}
            />
          </div>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            鮮度
            <Input
              value={maxAgeHours}
              onChange={(e) => setMaxAgeHours(e.target.value)}
              className="h-8 w-16"
            />
            時間
          </label>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            所要
            <Input value={maxMs} onChange={(e) => setMaxMs(e.target.value)} className="h-8 w-20" />
            ms
          </label>
          <Button size="sm" onClick={add} disabled={!label.trim() || !target || busy === "add"}>
            {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : <HeartPulse className="size-4" />}
            追加
          </Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}

        {rows === null ? (
          <p className="text-xs text-muted-foreground">読み込み中…</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">健全性チェックはまだありません。</p>
        ) : (
          <div className="rounded-md border divide-y">
            {rows.map((r) => (
              <div key={r.def.id} className="px-3 py-2 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={`inline-block size-2 rounded-full ${LEVEL[r.level].dot}`} />
                  <span className="font-medium">{r.def.label}</span>
                  <span className="text-xs text-muted-foreground">{r.targetName}</span>
                  <span className={`text-xs ${LEVEL[r.level].text}`}>{LEVEL[r.level].label}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => remove(r.def.id)}
                    disabled={busy === r.def.id}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
                <div className="space-y-0.5">
                  {r.findings.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 text-[11px]">
                      <span className={`inline-block size-1.5 rounded-full ${LEVEL[f.level].dot}`} />
                      <span className="text-muted-foreground w-24 shrink-0">
                        {RULE_LABEL[f.kind] ?? f.kind}
                      </span>
                      <span className={LEVEL[f.level].text}>{f.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
