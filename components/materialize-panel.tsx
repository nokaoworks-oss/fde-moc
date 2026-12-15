"use client";

import { DataTable } from "@/components/data-table";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, Loader2, ArrowDownToLine } from "lucide-react";
import { Button } from "@/components/ui/button";

type Status = {
  pipelineId: string;
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  computed: number;
  confirmed: number;
  pending: number;
  stale: number;
  issues: { key: string; column: string; expected: string; actual: string }[];
};

export function MaterializePanel({
  datasetId,
  onDone,
}: {
  datasetId: string;
  onDone?: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    fetch("/api/materializations")
      .then((r) => r.json())
      .then((d: { materializations?: Status[] }) =>
        setStatus((d.materializations ?? []).find((m) => m.sourceId === datasetId) ?? null),
      )
      .catch(() => setStatus(null));
  }, [datasetId]);

  useEffect(load, [load]);

  async function run(mode: "append" | "reconcile") {
    setBusy(mode);
    try {
      const res = await fetch(`/api/datasets/${status!.targetId}/rows/from`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: datasetId, mode }),
      });
      const d = await res.json();
      if (!res.ok) alert(d.error ?? "確定に失敗しました");
      load();
      onDone?.();
    } finally {
      setBusy("");
    }
  }

  if (!status) return null;
  const clean = status.stale === 0 && status.pending === 0;

  return (
    <div className="rounded-lg border bg-muted/30 p-3 space-y-2.5 text-sm">
      <div className="flex items-center gap-2">
        {clean ? (
          <CheckCircle2 className="size-4 text-primary shrink-0" />
        ) : (
          <AlertTriangle className="size-4 text-destructive shrink-0" />
        )}
        <span className="font-medium">「{status.targetName}」への確定</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          計算 {status.computed} ／ 一致 {status.confirmed}
          {status.pending > 0 && ` ／ 未確定 ${status.pending}`}
          {status.stale > 0 && ` ／ 食い違い ${status.stale}`}
        </span>
      </div>

      <p className="text-xs text-muted-foreground">
        {clean
          ? "確定済みの内容は、いま計算し直しても同じです。"
          : status.stale > 0
            ? "確定したあとに元データが変わりました。確定済みの行は自動では追従しないため、再確定が要ります。"
            : "まだ確定していない行があります。確定すると実データとして書き戻され、以後は自動で変わりません。"}
      </p>

      {status.issues.length > 0 && (
        <DataTable
          columns={[
            { key: "key", header: "主キー", attr: { name: "key", label: "主キー", type: "string" } },
            { key: "column", header: "列", attr: { name: "column", label: "列", type: "string" } },
            { key: "actual", header: "確定済み", attr: { name: "actual", label: "確定済み", type: "string" }, headClassName: "text-right", className: "text-right tabular-nums text-muted-foreground" },
            { key: "expected", header: "計算し直すと", attr: { name: "expected", label: "計算し直すと", type: "string" }, headClassName: "text-right", className: "text-right tabular-nums font-medium" },
          ]}
          rows={status.issues}
          rowKey={(_, n) => n}
          cell={(i, col) => String(i[col.key as "key" | "column" | "actual" | "expected"] ?? "")}
          max="max-h-56"
          local
        />
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy !== "" || status.pending === 0} onClick={() => run("append")}>
          {busy === "append" ? <Loader2 className="size-4 animate-spin" /> : <ArrowDownToLine className="size-4" />}
          未確定の{status.pending}件を確定
        </Button>
        <Button size="sm" variant={status.stale > 0 ? "default" : "outline"} disabled={busy !== "" || status.stale === 0} onClick={() => run("reconcile")}>
          {busy === "reconcile" ? <Loader2 className="size-4 animate-spin" /> : <ArrowDownToLine className="size-4" />}
          上書きして再確定
        </Button>
      </div>
    </div>
  );
}
