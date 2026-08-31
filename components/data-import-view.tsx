"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Upload, Loader2, FileSpreadsheet, X, Check, Save, RefreshCw } from "lucide-react";
import { DatasetPicker } from "@/components/dataset-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AttributeType } from "@/lib/ontology/schema";

type Column = { name: string; type: AttributeType; compatibleTypes?: AttributeType[] };
type ImportedTable = {
  file: string;
  raw: File; // 登録時に元ファイルを再送して全行を取り込む
  columns: Column[];
  rowCount: number;
  rows: Record<string, unknown>[];
  /** 読むのに使った文字コード。推定した結果は隠さず出す。 */
  encoding?: "utf-8" | "shift_jis";
};

const TYPES: { value: AttributeType; label: string }[] = [
  { value: "string", label: "文字列" },
  { value: "number", label: "数値" },
  { value: "date", label: "日付" },
  { value: "boolean", label: "真偽" },
  { value: "enum", label: "選択肢" },
];

/**
 * 取込＆データビューア。CSV/TSV/Excel/JSON を取り込み、構造（列＋推定型）と行を確認し、
 * スキーマを確定して「登録」できる。登録したデータセットは後続の加工・結合の対象になる。
 */
export function DataImportView() {
  const [tables, setTables] = useState<ImportedTable[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function importFile(file: File) {
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/ingest/table", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "取込に失敗しました");
        return;
      }
      setTables((prev) => {
        const next = [...prev.filter((t) => t.file !== data.file), { ...data, raw: file }];
        setActive(next.length - 1);
        return next;
      });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function remove(file: string) {
    setTables((prev) => {
      const next = prev.filter((t) => t.file !== file);
      setActive((a) => Math.max(0, Math.min(a, next.length - 1)));
      return next;
    });
  }

  const current = tables[active];

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) importFile(file);
  }

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">データ取り込み</h1>
          <p className="text-sm text-muted-foreground mt-1">
            CSV / TSV / Excel / JSON を取り込み、構造（列と型）を確認・確定して登録します。
          </p>
        </div>
        <div className="shrink-0">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,.xlsx,.xls,.json"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
          />
          <Button size="sm" onClick={() => fileInput.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            ファイルを取り込む
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {tables.length === 0 ? (
        <Card className={dragging ? "border-primary border-dashed bg-primary/5" : ""}>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <FileSpreadsheet className="size-8 mx-auto mb-3 opacity-40" />
            {dragging ? "ここにドロップして取り込む" : (
              <>
                ファイルをドラッグ＆ドロップ、または右上の「ファイルを取り込む」から選択してください。
                <br />
                <span className="text-xs">CSV / TSV / Excel / JSON に対応</span>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {tables.map((t, i) => (
              <span
                key={t.file}
                className={
                  "inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm cursor-pointer " +
                  (i === active ? "bg-primary text-primary-foreground border-primary" : "")
                }
                onClick={() => setActive(i)}
              >
                <FileSpreadsheet className="size-4 opacity-70" />
                {t.file}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(t.file);
                  }}
                  className="opacity-60 hover:opacity-100"
                  aria-label="閉じる"
                >
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
          </div>

          {current && <RegisterPanel key={current.file} table={current} />}
        </>
      )}
    </div>
  );
}

type Draft = { source: string; name: string; type: AttributeType; compatibleTypes: AttributeType[] };
type TargetDs = { id: string; name: string; columns: { name: string; type: string }[]; rowCount: number };
type ImportMode = "new" | "update";
type UpdateMode = "replace" | "merge";

/** スキーマ確定（データセット名＋各列の名前/型）→ 登録 or 既存更新。key=file で切替時にリセット。 */
function RegisterPanel({ table }: { table: ImportedTable }) {
  const [mode, setMode] = useState<ImportMode>("new");
  const [updateMode, setUpdateMode] = useState<UpdateMode>("replace");
  const [target, setTarget] = useState<TargetDs | null>(null);
  const [name, setName] = useState(table.file.replace(/\.[^.]+$/, ""));
  const [cols, setCols] = useState<Draft[]>(
    table.columns.map((c) => ({
      source: c.name,
      name: c.name,
      type: c.type,
      compatibleTypes: c.compatibleTypes ?? TYPES.map((t) => t.value),
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ message: string } | null>(null);

  const setCol = (i: number, patch: Partial<Draft>) =>
    setCols((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  async function register() {
    if (mode === "new" && !name.trim()) {
      setError("データセット名を入力してください");
      return;
    }
    if (mode === "update" && !target) {
      setError("更新先のデータセットを選択してください");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "update" && target) {
        const fd = new FormData();
        fd.append("file", table.raw);
        fd.append("mode", updateMode);
        const res = await fetch(`/api/datasets/${target.id}`, { method: "PUT", body: fd });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "更新に失敗しました");
          return;
        }
        const msg = updateMode === "merge"
          ? `「${target?.name}」を差分マージしました（追加: ${data.inserted}件、更新: ${data.updated}件）。`
          : `「${target?.name}」を全置換しました（${data.rowCount}行）。`;
        setDone({ message: msg });
      } else {
        const fd = new FormData();
        fd.append("file", table.raw);
        fd.append("name", name.trim());
        fd.append("columns", JSON.stringify(cols));
        const res = await fetch("/api/datasets", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "登録に失敗しました");
          return;
        }
        setDone({ message: `「${data.dataset.name}」を登録しました（${table.rowCount}行）。` });
      }
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Card>
        <CardContent className="py-4 flex items-center gap-3 text-sm">
          <Check className="size-4 text-primary" />
          <span>{done.message}</span>
          <Link href="/datasets" className="text-primary underline underline-offset-2">
            データセット一覧で確認
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        {/* 新規登録 / 既存更新 の切替 */}
        <div className="flex gap-2">
          <button
            onClick={() => setMode("new")}
            className={
              "rounded-md border px-3 py-1.5 text-sm transition-colors " +
              (mode === "new" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent")
            }
          >
            <Save className="size-3.5 inline mr-1.5" />
            新規登録
          </button>
          <button
            onClick={() => setMode("update")}
            className={
              "rounded-md border px-3 py-1.5 text-sm transition-colors " +
              (mode === "update" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent")
            }
          >
            <RefreshCw className="size-3.5 inline mr-1.5" />
            既存データセットを更新
          </button>
        </div>

        {mode === "new" ? (
          <div className="flex items-end gap-3">
            <label className="grid gap-1 text-sm flex-1 max-w-md">
              <span className="text-muted-foreground">データセット名</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="データセット名" />
            </label>
            <Button size="sm" onClick={register} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              登録する（全 {table.rowCount} 行）
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-sm text-muted-foreground">更新先データセットを選択</div>
            <DatasetPicker
              selectedId={target?.id ?? ""}
              onSelect={(ds) => setTarget(ds)}
            />
            {target && (
              <div className="flex items-end gap-3 flex-wrap">
                <div className="text-sm">
                  選択中: <span className="font-medium">{target.name}</span>
                  <span className="text-muted-foreground">（{target.columns.length}列 / {target.rowCount}行）</span>
                </div>
                <label className="grid gap-1 text-sm">
                  <span className="text-muted-foreground">更新モード</span>
                  <select
                    value={updateMode}
                    onChange={(e) => setUpdateMode(e.target.value as UpdateMode)}
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                  >
                    <option value="merge">差分マージ（主キーで照合）</option>
                    <option value="replace">全レコード置換</option>
                  </select>
                </label>
                <Button size="sm" onClick={register} disabled={busy}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  更新する（{table.rowCount} 行）
                </Button>
              </div>
            )}
            {target && (
              <p className="text-xs text-muted-foreground">
                {updateMode === "merge"
                  ? `主キー「${target.columns[0]?.name}」で照合し、一致する行は上書き・新しい行は追加します。`
                  : `既存の全行を削除し、取り込んだ ${table.rowCount} 行で置き換えます。`}
              </p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {/* データテーブル（ヘッダーに列名編集・型選択を統合） */}
        <div>
          <div className="text-xs text-muted-foreground mb-1 flex flex-wrap items-center gap-2">
            <span>
              {table.rowCount > table.rows.length
                ? `先頭 ${table.rows.length} 行を表示（全 ${table.rowCount} 行）`
                : `全 ${table.rowCount} 行`}
            </span>
            {table.encoding === "shift_jis" && (
              <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-amber-700 dark:text-amber-400">
                Shift_JIS として読みました。日本語が正しく見えているか確かめてください
              </span>
            )}
          </div>
          <div className="rounded-lg border overflow-auto max-h-[480px]">
            <Table>
              <TableHeader className="sticky top-0 bg-muted z-10">
                <TableRow>
                  {cols.map((c, i) => (
                    <TableHead key={c.source} className="align-top py-2 min-w-[140px] h-auto">
                      <div className="flex flex-col gap-1">
                        {mode === "new" ? (
                          <Input
                            value={c.name}
                            onChange={(e) => setCol(i, { name: e.target.value })}
                            className="h-7 text-xs"
                          />
                        ) : (
                          <span className="text-xs font-medium text-foreground truncate">{c.name}</span>
                        )}
                        {mode === "new" && (
                          <select
                            value={c.type}
                            onChange={(e) => setCol(i, { type: e.target.value as AttributeType })}
                            className="w-full h-7 rounded-md border bg-background px-1.5 text-xs"
                          >
                            {TYPES.filter((t) => c.compatibleTypes.includes(t.value)).map((t) => (
                              <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((r, i) => (
                  <TableRow key={i}>
                    {table.columns.map((c) => (
                      <TableCell key={c.name} className="whitespace-nowrap text-xs">
                        {String(r[c.name] ?? "")}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
