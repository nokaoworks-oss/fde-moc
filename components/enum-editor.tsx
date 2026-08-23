"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * enum 属性のインライン編集。値を変えると /api/objects に保存し画面を更新。
 * 対象属性が defs/rules の源泉なら、変更時にサーバ側で派生値が自動再算定される（連鎖）。
 */
export function EnumEditor({
  type,
  id,
  attrName,
  options,
  value,
}: {
  type: string;
  id: string;
  attrName: string;
  options: string[];
  value: string;
}) {
  const router = useRouter();
  const [val, setVal] = useState(value ?? "");
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);

  async function onChange(next: string) {
    setVal(next);
    setSaved(false);
    await fetch("/api/objects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id, key: attrName, value: next }),
    });
    start(() => {
      router.refresh();
      setSaved(true);
    });
  }

  return (
    <span className="inline-flex items-center gap-2">
      <select
        value={val}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 rounded-md border bg-background px-2 text-sm"
      >
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      {saved && !pending && <span className="text-xs text-primary">保存</span>}
    </span>
  );
}
