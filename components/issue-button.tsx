"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CircleDot, Loader2, Check } from "lucide-react";

/**
 * どの画面からでも issue を起票する共通部品。
 *
 * 画面ごとに起票フォームを置くと、**どこから挙がった話か**が本文の書き方任せになり、
 * あとで「このデータセットの issue」を探せなくなる。
 * 呼び出し側は `target`（どの機能の、何について）だけ渡し、形は 1 か所で決める。
 *
 * **その場で直さない。** 挙げるだけで、対応は人が決める ――
 * 検証・健全性チェックと同じ構え。
 */
export function IssueButton({
  target,
  defaultTitle = "",
  label = "issue",
  className = "",
}: {
  /** どこから挙がったか（例: `データセット: 売上_統合`）。一覧で辿る鍵になる。 */
  target: string;
  defaultTitle?: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  // 画面の外を触ったら閉じる。書きかけは消さずに残す（閉じただけで消えると書き直しになる）
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  async function submit() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim(), body: body.trim(), target }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError("起票に失敗しました");
      return;
    }
    setDone(true);
    setTitle("");
    setBody("");
    setOpen(false);
    setTimeout(() => setDone(false), 2500);
  }

  return (
    <div className={`relative inline-block ${className}`}>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen((v) => !v)}
        title={`${target} について issue を起票する`}
      >
        {done ? <Check className="size-3.5 text-primary" /> : <CircleDot className="size-3.5" />}
        {done ? "起票しました" : label}
      </Button>

      {open && (
        <div
          ref={boxRef}
          className="absolute right-0 z-50 mt-1 w-80 space-y-2 rounded-md border bg-card p-3 shadow-lg"
        >
          <p className="truncate text-[11px] text-muted-foreground" title={target}>
            {target}
          </p>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="何が問題か（一行で）"
            className="h-8"
            autoFocus
          />
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="詳しく（任意）"
            rows={3}
            className="text-sm"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              やめる
            </Button>
            <Button size="sm" onClick={submit} disabled={!title.trim() || busy}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              起票する
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
