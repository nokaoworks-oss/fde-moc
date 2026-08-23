"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Workflow, Play, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export type TriggerRow = {
  id: string;
  label: string;
  event: string; // on.on
  effectLabel: string; // 後続処理の表示名
};

const EVENT_LABELS: Record<string, string> = {
  "object.created": "作成時",
  "object.changed": "属性変化時",
  "dataset.updated": "データセット更新時",
  webhook: "Webhook",
  schedule: "スケジュール",
};

/** 型に紐づく既存トリガーの一覧＋手動「今すぐ実行」（schedule/webhook のモック評価）。 */
export function TriggerList({ triggers }: { triggers: TriggerRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; msg: string } | null>(null);

  async function fire(id: string) {
    setBusy(id);
    setResult(null);
    try {
      const res = await fetch("/api/triggers/fire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ triggerId: id }),
      });
      const data = await res.json();
      const n = Array.isArray(data.fired) ? data.fired.length : 0;
      setResult({ id, msg: n > 0 ? `${n}件に後続処理を適用しました` : "対象なし（フィルタ不成立）" });
      if (n > 0) router.refresh();
    } finally {
      setBusy(null);
    }
  }

  if (triggers.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-muted-foreground">トリガー（自動化）</div>
      <ul className="space-y-1.5">
        {triggers.map((t) => (
          <li
            key={t.id}
            className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm"
          >
            <Workflow className="size-4 text-primary" />
            <span className="font-medium">{t.label}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {EVENT_LABELS[t.event] ?? t.event}
            </span>
            <span className="text-xs text-muted-foreground">→ {t.effectLabel}</span>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => fire(t.id)}
              disabled={busy === t.id}
            >
              {busy === t.id ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              今すぐ実行
            </Button>
            {result?.id === t.id && (
              <span className="w-full text-xs text-muted-foreground">{result.msg}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
