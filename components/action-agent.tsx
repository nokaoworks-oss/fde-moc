"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * 自然文で指示すると、AIが実行可能なアクション部品から選んで実行する。
 * 例: 「承認して」→ AI が定義済みのアクション部品から該当するものを選んで実行。
 */
export function ActionAgent({ type, id }: { type: string; id: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/ai/act", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, instruction: text }),
      });
      const data = await res.json();
      if (data.ok) {
        setResult({ ok: true, msg: `「${data.ran}」を実行しました` });
        setText("");
        router.refresh();
      } else {
        setResult({ ok: false, msg: data.message ?? "実行できませんでした" });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Sparkles className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-primary" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder="AIに指示（例: 承認して）"
            className="pl-8"
          />
        </div>
        <Button size="sm" variant="outline" onClick={send} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : "指示"}
        </Button>
      </div>
      {result && (
        <p className={`text-xs ${result.ok ? "text-primary" : "text-muted-foreground"}`}>
          {result.msg}
        </p>
      )}
    </div>
  );
}
