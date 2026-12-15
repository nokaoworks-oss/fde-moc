"use client";

import { useEffect, useState } from "react";
import { Archive, Loader2, RotateCcw, Trash2, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/data-table";

type Snapshot = {
  id: string;
  label: string;
  createdAt: string;
  bytes: number;
  files: number;
};

const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
};

const fmtBytes = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;

export function BackupView() {
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null);
  const [dataRoot, setDataRoot] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState("");

  function load() {
    fetch("/api/backups")
      .then((r) => r.json())
      .then((d) => {
        setSnaps(d.snapshots ?? []);
        setDataRoot(d.dataRoot ?? "");
      })
      .catch(() => setSnaps([]));
  }

  useEffect(load, []);

  async function post(body: Record<string, string>, key: string) {
    setBusy(key);
    try {
      const res = await fetch("/api/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) alert((await res.json()).error ?? "失敗しました");
      setLabel("");
      load();
    } finally {
      setBusy("");
    }
  }

  async function remove(id: string) {
    if (!confirm("このバックアップを削除します。よろしいですか？")) return;
    setBusy(id);
    try {
      await fetch(`/api/backups?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      load();
    } finally {
      setBusy("");
    }
  }

  async function restore(s: Snapshot) {
    if (
      !confirm(
        `${fmtTime(s.createdAt)} の状態に戻します。\n` +
          "現在のデータは自動で退避してから差し替えます。よろしいですか？",
      )
    )
      return;
    await post({ restore: s.id }, s.id);
  }

  if (!snaps) return <div className="text-sm text-muted-foreground">読込中…</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="メモ（例: 設定変更の前）"
          className="h-9 w-56"
        />
        <Button size="sm" onClick={() => post({ label }, "create")} disabled={busy !== ""}>
          {busy === "create" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Archive className="size-4" />
          )}
          今すぐバックアップ
        </Button>
        <span className="text-xs text-muted-foreground">
          サーバ起動時にも自動で取得します（直近6時間以内にあれば省略）。最新30世代を保持。
        </span>
      </div>

      {dataRoot && (
        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <FolderOpen className="size-3.5 mt-0.5 shrink-0" />
          <div>
            保存場所: <code className="text-foreground">{dataRoot}</code>
            <div className="mt-0.5">
              このフォルダごと別ドライブやクラウドストレージへ複製すれば、PC が壊れても復旧できます。
              環境変数 <code>FDEMOC_DATA_DIR</code> で場所を変更できます。
            </div>
          </div>
        </div>
      )}

      {snaps.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Archive className="size-8 mx-auto mb-3 opacity-40" />
            バックアップがありません。「今すぐバックアップ」で取得してください。
          </CardContent>
        </Card>
      ) : (
        <DataTable
          columns={[
            { key: "createdAt", header: "取得日時", attr: { name: "createdAt", label: "取得日時", type: "date" }, className: "whitespace-nowrap" },
            { key: "label", header: "メモ", attr: { name: "label", label: "メモ", type: "string" }, className: "text-muted-foreground" },
            { key: "files", header: "DB数", attr: { name: "files", label: "DB数", type: "number" }, className: "text-muted-foreground tabular-nums" },
            { key: "bytes", header: "サイズ", attr: { name: "bytes", label: "サイズ", type: "number" }, className: "text-muted-foreground tabular-nums" },
            { key: "__actions", header: "", headClassName: "w-40", className: "text-right" },
          ]}
          rows={snaps}
          rowKey={(s) => s.id}
          local
          cell={(s, c) =>
            c.key === "createdAt" ? (
              fmtTime(s.createdAt)
            ) : c.key === "bytes" ? (
              fmtBytes(s.bytes)
            ) : c.key === "__actions" ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="mr-1"
                  disabled={busy !== ""}
                  onClick={() => restore(s)}
                >
                  {busy === s.id ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <RotateCcw className="size-4" />
                  )}
                  復元
                </Button>
                <Button size="sm" variant="ghost" disabled={busy !== ""} onClick={() => remove(s.id)}>
                  <Trash2 className="size-4" />
                </Button>
              </>
            ) : (
              String(s[c.key as "label" | "files"])
            )
          }
        />
      )}
    </div>
  );
}
