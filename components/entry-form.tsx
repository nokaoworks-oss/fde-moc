"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2, Loader2, Check, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * 汎用の伝票入力（親子フォーム）。1伝票＝N明細を1画面で入力し、指定した2列の合計が
 * 一致しないと登録できない。会計の複合仕訳入力（貸借一致）を成立させるための部品だが、
 * 会計固有の語は持たず、受発注の明細入力や経費精算にもそのまま使える。
 *
 * 書き込み先はデータセット。登録するとパイプラインが連鎖再計算され、オントロジーと
 * 業務アプリまで自動で追随する。
 */

export type FormField = {
  column: string;
  label: string;
  input?: "text" | "number" | "date" | "select";
  required?: boolean;
};
export type FormConfig = {
  dataset: string;
  idColumn: string;
  groupColumn: string;
  groupPrefix?: string;
  lineColumn?: string;
  header: FormField[];
  lines: FormField[];
  balance?: { left: string; right: string };
};

type Row = Record<string, string>;
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const blank = (fields: FormField[]): Row =>
  Object.fromEntries(fields.map((f) => [f.column, ""]));

export function EntryForm({
  config,
  options,
  nextGroupNo,
  onSaved,
}: {
  config: FormConfig;
  options?: Record<string, { value: string; label: string }[]>;
  nextGroupNo?: string;
  onSaved?: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const initialHeader = (): Row => {
    const h = blank(config.header);
    for (const f of config.header) if (f.input === "date") h[f.column] = today;
    return h;
  };
  const [header, setHeader] = useState<Row>(initialHeader);
  const [rows, setRows] = useState<Row[]>([blank(config.lines), blank(config.lines)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const totals = useMemo(() => {
    if (!config.balance) return null;
    const left = rows.reduce((a, r) => a + num(r[config.balance!.left]), 0);
    const right = rows.reduce((a, r) => a + num(r[config.balance!.right]), 0);
    return { left, right, diff: left - right };
  }, [rows, config.balance]);

  const labelOf = (col: string) =>
    config.lines.find((f) => f.column === col)?.label ?? col;

  /** 入力済みの明細（すべて空の行は無視する）。 */
  const filled = rows.filter((r) => Object.values(r).some((v) => String(v).trim() !== ""));

  const missing = filled.length === 0
    ? "明細を入力してください"
    : [...config.header, ...config.lines].find((f) => {
        if (!f.required) return false;
        if (config.header.includes(f)) return String(header[f.column] ?? "").trim() === "";
        return filled.some((r) => String(r[f.column] ?? "").trim() === "");
      })?.label;

  const unbalanced = totals ? totals.diff !== 0 : false;
  const canSave = !busy && !missing && !unbalanced;

  function setRow(i: number, col: string, v: string) {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [col]: v } : r)));
  }

  async function submit() {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const no = nextGroupNo ?? `${config.groupPrefix ?? "V"}${Date.now().toString(36)}`;
      const payload = filled.map((r, i) => {
        const line = String(i + 1);
        const row: Row = { ...header, ...r, [config.groupColumn]: no, [config.idColumn]: `${no}-${line}` };
        if (config.lineColumn) row[config.lineColumn] = line;
        // 未入力の数値欄は 0 で埋める（借方だけ／貸方だけの行を許すため）
        for (const f of config.lines) if (f.input === "number" && !String(row[f.column] ?? "").trim()) row[f.column] = "0";
        return row;
      });
      const res = await fetch(`/api/datasets/${config.dataset}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "登録に失敗しました");
        return;
      }
      setSaved(`${no} を登録しました（${payload.length}明細）`);
      setHeader(initialHeader());
      setRows([blank(config.lines), blank(config.lines)]);
      onSaved?.();
    } catch {
      setError("登録に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  const field = (f: FormField, value: string, onChange: (v: string) => void) => {
    const opts = options?.[f.column];
    if (f.input === "select" && opts)
      return (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-full rounded-md border bg-background px-1 text-xs"
        >
          <option value="">—</option>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>{o.value} {o.label}</option>
          ))}
        </select>
      );
    return (
      <Input
        type={f.input === "date" ? "date" : "text"}
        inputMode={f.input === "number" ? "numeric" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={"h-8 text-xs " + (f.input === "number" ? "text-right tabular-nums" : "")}
      />
    );
  };

  return (
    <div className="space-y-2">
      {/* 伝票ヘッダ */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-0.5">
          <span className="text-[10px] text-muted-foreground">{config.groupColumn}</span>
          <div className="h-8 rounded-md border bg-muted/40 px-2 flex items-center text-xs tabular-nums">
            {nextGroupNo ?? "自動採番"}
          </div>
        </div>
        {config.header.map((f) => (
          <div key={f.column} className="grid gap-0.5 min-w-32">
            <span className="text-[10px] text-muted-foreground">{f.label}{f.required && " *"}</span>
            {field(f, header[f.column] ?? "", (v) => setHeader((h) => ({ ...h, [f.column]: v })))}
          </div>
        ))}
      </div>

      {/* 明細 */}
      <div className="rounded border overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b bg-muted/30">
              {config.lines.map((f) => (
                <th key={f.column} className="px-1.5 py-1 text-left text-[10px] font-medium text-muted-foreground whitespace-nowrap">
                  {f.label}{f.required && " *"}
                </th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b last:border-0">
                {config.lines.map((f) => (
                  <td key={f.column} className="px-1 py-1">
                    {field(f, r[f.column] ?? "", (v) => setRow(i, f.column, v))}
                  </td>
                ))}
                <td className="px-1">
                  <button
                    onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : rs))}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="行を削除"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => setRows((rs) => [...rs, blank(config.lines)])} className="text-xs text-primary hover:underline">
          ＋ 明細を追加
        </button>

        {totals && (
          <div className="ml-auto flex items-center gap-3 text-xs tabular-nums">
            <span>{labelOf(config.balance!.left)}合計 <strong>{totals.left.toLocaleString()}</strong></span>
            <span>{labelOf(config.balance!.right)}合計 <strong>{totals.right.toLocaleString()}</strong></span>
            <span className={totals.diff === 0 ? "text-primary" : "text-destructive font-medium"}>
              差額 {totals.diff.toLocaleString()}
            </span>
          </div>
        )}
      </div>

      {unbalanced && (
        <p className="text-xs text-destructive inline-flex items-center gap-1">
          <AlertTriangle className="size-3.5" />
          貸借の合計金額が一致していません。一致するまで登録できません。
        </p>
      )}
      {missing && !unbalanced && <p className="text-xs text-muted-foreground">{missing === "明細を入力してください" ? missing : `${missing} は必須です`}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
      {saved && <p className="text-xs text-primary inline-flex items-center gap-1"><Check className="size-3.5" />{saved}</p>}

      <Button size="sm" onClick={submit} disabled={!canSave}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        登録
      </Button>
    </div>
  );
}
