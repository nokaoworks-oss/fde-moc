"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * 実行可能なアクション部品をボタンで表示。状態に応じて defs から決まる（ハードコードなし）。
 * クリックで /api/actions/run を呼び、状態遷移＋ルール再計算を反映する。
 */
export function ActionBar({
  type,
  id,
  actions,
}: {
  type: string;
  id: string;
  actions: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [running, setRunning] = useState<string | null>(null);

  async function run(actionId: string) {
    setRunning(actionId);
    try {
      await fetch("/api/actions/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionId, type, id }),
      });
      router.refresh();
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Button key={a.id} size="sm" onClick={() => run(a.id)} disabled={!!running}>
          {running === a.id ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Zap className="size-4" />
          )}
          {a.label}
        </Button>
      ))}
    </div>
  );
}
