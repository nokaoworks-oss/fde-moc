"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Workflow, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * 業務フロー（合成部品）を実行するボタン。複数アクションを順に実行する。
 * 実行可能なフローだけ表示され（startableFlows）、結果に実行ステップを示す。
 */
export function FlowBar({
  type,
  id,
  flows,
}: {
  type: string;
  id: string;
  flows: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [running, setRunning] = useState<string | null>(null);
  const [ran, setRan] = useState<string[] | null>(null);

  async function run(flowId: string) {
    setRunning(flowId);
    setRan(null);
    try {
      const res = await fetch("/api/flows/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flowId, type, id }),
      });
      const data = await res.json();
      if (data.ok) {
        setRan(data.ran ?? []);
        router.refresh();
      }
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {flows.map((f) => (
          <Button key={f.id} size="sm" variant="secondary" onClick={() => run(f.id)} disabled={!!running}>
            {running === f.id ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Workflow className="size-4" />
            )}
            {f.label}
          </Button>
        ))}
      </div>
      {ran && (
        <p className="text-xs text-primary">
          実行: {ran.length ? ran.join(" → ") : "（実行可能なステップなし）"}
        </p>
      )}
    </div>
  );
}
