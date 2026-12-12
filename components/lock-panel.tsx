"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, LockOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * データロック（編集ロック）の設定。
 *
 * **ロックするか否かだけ**。掛けると、そのデータセットは追加も訂正も削除も
 * できなくなる。確定した範囲を守るためのもので、業務固有の語はここに出てこない。
 *
 * **「締め」とは呼ばない** ―― 会計の用語で、他の業務の利用者には通じない
 * （実際に「意味が分からない」と指摘された）。
 *
 * 行を絞る形（「この列がこの値以下だけ」）は定義としては読めるが、画面からは
 * 作れない（`lib/ontology/schema.ts` の `editLockDef`）。
 */

type Lock = { id: string; dataset: string; label: string; column: string; until: string };

export function LockPanel({
  datasetId,
  datasetName,
}: {
  datasetId: string;
  datasetName: string;
}) {
  const [lock, setLock] = useState<Lock | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    fetch("/api/defs/lock")
      .then((r) => r.json())
      .then((d: { locks?: Lock[] }) =>
        setLock((d.locks ?? []).find((l) => l.dataset === datasetId) ?? null),
      )
      .catch(() => setLock(null));
  }, [datasetId]);

  useEffect(load, [load]);

  async function set(locked: boolean) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/defs/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataset: datasetId, label: datasetName, locked }),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "保存に失敗しました");
      load();
    } finally {
      setBusy(false);
    }
  }

  // 範囲つきのロックは画面からは作れないが、定義にあれば中身を正しく伝える
  const ranged = Boolean(lock?.column && lock?.until);

  return (
    <div className="rounded-lg border bg-muted/30 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {lock ? (
          <Lock className="size-4 text-primary shrink-0" />
        ) : (
          <LockOpen className="size-4 text-muted-foreground shrink-0" />
        )}
        <span className="font-medium">データロック</span>
        <span className="text-xs text-muted-foreground">
          {!lock
            ? "ロックしていません（追加・訂正・削除ができます）"
            : ranged
              ? `${lock!.column} が ${lock!.until} 以前の行は変更できません`
              : "ロック中です（追加・訂正・削除ができません）"}
        </span>
        <Button
          size="sm"
          variant={lock ? "outline" : "default"}
          className="ml-auto"
          disabled={busy}
          onClick={() => set(!lock)}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {lock ? "ロックを解除" : "ロックする"}
        </Button>
      </div>
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </div>
  );
}
