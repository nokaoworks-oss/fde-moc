"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, LockOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";

/**
 * データロック（編集ロック）の設定。
 *
 * 「この列がこの値以下の行は動かせない」という 1 本の規則だけで表す。
 * 会計なら計上日でロックするが、業務固有の語はここに出てこない。
 * ロックした範囲を直したいときは、ロックしていない期間に反対の記録を立てる。
 *
 * **「締め」とは呼ばない** ―― 会計の用語で、他の業務の利用者には通じない
 * （実際に「意味が分からない」と指摘された）。
 */

type Lock = { id: string; dataset: string; label: string; column: string; until: string };

export function LockPanel({
  datasetId,
  datasetName,
  columns,
}: {
  datasetId: string;
  datasetName: string;
  columns: { name: string; label?: string }[];
}) {
  const [lock, setLock] = useState<Lock | null>(null);
  const [column, setColumn] = useState("");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    fetch("/api/defs/lock")
      .then((r) => r.json())
      .then((d: { locks?: Lock[] }) => {
        const found = (d.locks ?? []).find((l) => l.dataset === datasetId) ?? null;
        setLock(found);
        setColumn(found?.column ?? "");
        setUntil(found?.until ?? "");
      })
      .catch(() => setLock(null));
  }, [datasetId]);

  useEffect(load, [load]);

  async function save(value: string) {
    if (value && !column) return alert("判定に使う列を選んでください");
    setBusy(true);
    try {
      const res = await fetch("/api/defs/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataset: datasetId,
          label: datasetName,
          column: column || "-",
          until: value,
        }),
      });
      if (!res.ok) alert((await res.json()).error ?? "保存に失敗しました");
      load();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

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
          {lock
            ? `${lock.column} が ${lock.until} 以前の行は変更できません`
            : "ロックしていません（どの行も自由に変更できます）"}
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setOpen((v) => !v)}>
          {open ? "閉じる" : lock ? "変更" : "ロックする"}
        </Button>
      </div>

      {open && (
        <div className="mt-3 space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground w-24">判定する列</span>
            <StyledSelect
              value={column}
              onChange={setColumn}
              className="w-44"
              options={[["", "（列を選択）"], ...columns.map((c) => [c.name, c.label ?? c.name] as [string, string])]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground w-24">この値までロック</span>
            <Input
              value={until}
              onChange={(e) => setUntil(e.target.value)}
              placeholder="例: 2026-08-31"
              className="h-9 w-44"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            指定した値<b>以下</b>の行が対象になります。日付なら「その日までロックする」という意味です。
          </p>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => save(until)}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              ロックする
            </Button>
            {lock && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => save("")}>
                ロックを解除
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
