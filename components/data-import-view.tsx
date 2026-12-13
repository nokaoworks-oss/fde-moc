"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  Upload,
  Loader2,
  FileSpreadsheet,
  X,
  Check,
  Save,
  RefreshCw,
  HelpCircle,
  AlertTriangle,
} from "lucide-react";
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
import type { ColumnDoubt } from "@/lib/ingest/doubts";
import type { TypeViolation } from "@/lib/ingest/columns";
import { WRITE_MODES, WRITE_MODE_ORDER, type WriteMode } from "@/lib/datasets/write-modes";

type Column = { name: string; type: AttributeType; compatibleTypes?: AttributeType[] };
type ImportedTable = {
  file: string;
  raw: File; // 登録時に元ファイルを再送して全行を取り込む
  columns: Column[];
  rowCount: number;
  rows: Record<string, unknown>[];
  /** 読むのに使った文字コード。推定した結果は隠さず出す。 */
  encoding?: "utf-8" | "shift_jis";
  /** 推定の根拠が弱い列。確定する前に人に決めてもらう。 */
  doubts?: ColumnDoubt[];
};

const TYPES: { value: AttributeType; label: string }[] = [
  { value: "string", label: "文字列" },
  { value: "number", label: "数値" },
  { value: "date", label: "日付" },
  { value: "boolean", label: "真偽" },
  { value: "enum", label: "選択肢" },
];

/**
 * 取込＆データビューア。CSV/TSV/Excel を取り込み、構造（列＋推定型）と行を確認し、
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
            表形式のファイル（CSV / TSV / Excel）を取り込み、構造（列と型）を確認・確定して登録します。
          </p>
        </div>
        <div className="shrink-0">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,.xlsx,.xls"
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
                <span className="text-xs">CSV / TSV / Excel に対応（表形式のみ）</span>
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
type UpdateMode = WriteMode;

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
  /**
   * 疑義のある列のうち、人が型を決めた列。
   *
   * 「触らなかった」と「見て、推定のままでよいと決めた」は、画面からは
   * 同じに見える。だから決めたことを記録して、決まるまで登録させない
   * ―― 取り込みは一度きりで、あとから型を直す口が無い。
   */
  const [decided, setDecided] = useState<Record<string, true>>({});
  /** 既存更新のとき、確定したスキーマに合わなかった列（サーバの判定結果）。 */
  const [violations, setViolations] = useState<TypeViolation[] | null>(null);
  /** 合わないことを承知のうえで取り込む、と人が決めたか。 */
  const [acceptTypes, setAcceptTypes] = useState(false);

  const doubts = table.doubts ?? [];
  const pending = mode === "new" ? doubts.filter((d) => !decided[d.column]) : [];

  const setCol = (i: number, patch: Partial<Draft>) =>
    setCols((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  /** 疑義のある列の型を決める（決めたことも記録する）。 */
  function decide(column: string, type: AttributeType) {
    const i = cols.findIndex((c) => c.name === column);
    if (i >= 0) setCol(i, { type });
    setDecided((d) => ({ ...d, [column]: true }));
  }

  async function register() {
    if (mode === "new" && !name.trim()) {
      setError("データセット名を入力してください");
      return;
    }
    if (mode === "update" && !target) {
      setError("更新先のデータセットを選択してください");
      return;
    }
    if (pending.length > 0) {
      setError(
        `型が確定していない列があります: 「${pending.map((d) => d.column).join("」「")}」。` +
          "下の「確認が必要な列」でそれぞれ型を決めてください。",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "update" && target) {
        const put = (confirmReplace: boolean) => {
          const fd = new FormData();
          fd.append("file", table.raw);
          fd.append("mode", updateMode);
          if (acceptTypes) fd.append("typeCheck", "accept");
          if (confirmReplace) fd.append("confirmReplace", "1");
          return fetch(`/api/datasets/${target.id}`, { method: "PUT", body: fd });
        };
        let res = await put(false);
        let data = await res.json();
        // 登録アプリの入力先への全置換は、止めて確認する。確認されたら続ける
        if (res.status === 409 && data.needsConfirm && window.confirm(data.error)) {
          res = await put(true);
          data = await res.json();
        }
        if (!res.ok) {
          setError(data.error ?? "更新に失敗しました");
          // 確定したスキーマに合わない値があった。直しには行かず、人に決めさせる
          setViolations(Array.isArray(data.violations) ? data.violations : null);
          return;
        }
        setViolations(null);
        const detail =
          updateMode === "merge"
            ? `追加: ${data.inserted}件、更新: ${data.updated}件`
            : `${data.rowCount}行`;
        const msg = `「${target?.name}」を${WRITE_MODES[updateMode].label}しました（${detail}）。`;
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
            <Button size="sm" onClick={register} disabled={busy || pending.length > 0}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              登録する（全 {table.rowCount} 行）
            </Button>
            {pending.length > 0 && (
              <span className="pb-2 text-xs text-amber-700 dark:text-amber-400">
                確認が必要な列が {pending.length} 件あります
              </span>
            )}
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
                  <span className="text-muted-foreground">書き込み方</span>
                  <select
                    value={updateMode}
                    onChange={(e) => setUpdateMode(e.target.value as UpdateMode)}
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                  >
                    {WRITE_MODE_ORDER.map((m) => (
                      <option key={m} value={m}>
                        {WRITE_MODES[m].label}
                      </option>
                    ))}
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
                {WRITE_MODES[updateMode].desc}
                {updateMode === "replace"
                  ? `（取り込む行数: ${table.rowCount}）`
                  : `（主キーは「${target.columns[0]?.name}」）`}
              </p>
            )}
          </div>
        )}

        {/* 型の疑義。推定の根拠が弱い列だけを出す（全列に聞くと誰も読まない） */}
        {mode === "new" && doubts.length > 0 && (
          <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium">
              <HelpCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="whitespace-nowrap">確認が必要な列</span>
              <span className="font-normal text-xs text-muted-foreground">
                推定の根拠が弱い列です。型はここで確定し、あとから直す口はありません
              </span>
            </div>
            {doubts.map((d) => {
              const col = cols.find((c) => c.name === d.column);
              return (
                <div key={d.column} className="rounded-md border bg-background p-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{d.column}</span>
                    {decided[d.column] ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 px-2 py-0.5 text-[10px] text-primary">
                        <Check className="size-3" />
                        確定
                      </span>
                    ) : (
                      <span className="rounded-full border border-amber-500/50 px-2 py-0.5 text-[10px] text-amber-700 dark:text-amber-400">
                        未確定
                      </span>
                    )}
                    {d.examples.length > 0 && (
                      <span className="text-xs text-muted-foreground">
                        例: {d.examples.join("、")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs">{d.message}</p>
                  <p className="text-xs text-muted-foreground">{d.hint}</p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {TYPES.filter((t) => d.choices.includes(t.value)).map((t) => (
                      <button
                        key={t.value}
                        onClick={() => decide(d.column, t.value)}
                        className={
                          "rounded-md border px-2.5 py-1 text-xs transition-colors " +
                          (col?.type === t.value && decided[d.column]
                            ? "bg-primary text-primary-foreground border-primary"
                            : "hover:bg-accent")
                        }
                      >
                        {t.label}
                        {col?.type === t.value && !decided[d.column] && "（推定）"}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 既存更新のスキーマチェック。直しには行かず、人に決めさせる */}
        {mode === "update" && violations && violations.length > 0 && (
          <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <AlertTriangle className="size-4 text-destructive" />
              確定したスキーマに合わない値があります
            </div>
            <ul className="space-y-1 text-xs">
              {violations.map((v) => (
                <li key={v.column}>
                  <span className="font-medium">{v.column}</span>（
                  {TYPES.find((t) => t.value === v.expected)?.label ?? v.expected}）に
                  {v.count} 件 —— 例: {v.examples.join("、")}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              列の型は最初の取り込みで確定しています。元のファイルを直すのが本筋です。
              そのまま取り込むと、型は「{TYPES.find((t) => t.value === violations[0].expected)?.label}」の
              ままで中身は文字列になります（集計・大小比較がずれます）。
            </p>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={acceptTypes}
                onChange={(e) => setAcceptTypes(e.target.checked)}
              />
              承知のうえで、このまま取り込む
            </label>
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
                            onChange={(e) => decide(c.name, e.target.value as AttributeType)}
                            className={
                              "w-full h-7 rounded-md border bg-background px-1.5 text-xs " +
                              (pending.some((d) => d.column === c.name)
                                ? "border-amber-500 ring-1 ring-amber-500/40"
                                : "")
                            }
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
