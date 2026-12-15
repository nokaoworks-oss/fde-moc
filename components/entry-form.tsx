"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2, Loader2, Check, AlertTriangle, Search, Save, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { revisionOf } from "@/lib/datasets/revision";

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
  optionErrors,
  nextGroupNo,
  onSaved,
}: {
  config: FormConfig;
  options?: Record<string, { value: string; label: string }[]>;
  optionErrors?: Record<string, string>;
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
  const [editing, setEditing] = useState("");
  const [baseRevision, setBaseRevision] = useState("");
  const [stale, setStale] = useState(false);
  const [lookup, setLookup] = useState("");

  const totals = useMemo(() => {
    if (!config.balance) return null;
    const left = rows.reduce((a, r) => a + num(r[config.balance!.left]), 0);
    const right = rows.reduce((a, r) => a + num(r[config.balance!.right]), 0);
    return { left, right, diff: left - right };
  }, [rows, config.balance]);

  const labelOf = (col: string) =>
    [...config.lines, ...config.header].find((f) => f.column === col)?.label ?? col;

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

  function reset() {
    setHeader(initialHeader());
    setRows([blank(config.lines), blank(config.lines)]);
    setEditing("");
    setBaseRevision("");
    setStale(false);
    setError("");
  }

  async function recall(no: string, invert = false) {
    const target = no.trim();
    if (!target) return;
    setBusy(true);
    setError("");
    setStale(false);
    setSaved("");
    try {
      const res = await fetch(`/api/datasets/${config.dataset}?limit=100000`);
      const data = (await res.json()) as {
        rows?: Row[];
        meta?: { columns?: { name: string }[] };
      };
      const found = (data.rows ?? []).filter(
        (r) => String(r[config.groupColumn] ?? "").trim() === target,
      );
      if (found.length === 0) {
        setError(`${target} は見つかりませんでした`);
        return;
      }
      const cols = (data.meta?.columns ?? []).map((c) => c.name);
      setBaseRevision(invert ? "" : revisionOf(found, cols));
      const h = blank(config.header);
      for (const f of config.header) h[f.column] = String(found[0][f.column] ?? "");
      if (invert) for (const f of config.header) if (f.input === "date") h[f.column] = today;
      setHeader(h);
      setRows(
        found.map((r) => {
          const line = blank(config.lines);
          for (const f of config.lines) line[f.column] = String(r[f.column] ?? "");
          if (invert && config.balance) {
            const l = line[config.balance.left];
            line[config.balance.left] = line[config.balance.right];
            line[config.balance.right] = l;
          }
          return line;
        }),
      );
      setEditing(invert ? "" : target);
      if (invert) setSaved(`${target} の打ち消しの記録を用意しました。内容を確認して登録してください`);
    } catch {
      setError("呼び出しに失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function removeGroup() {
    if (!editing) return;
    if (!confirm(`${editing} を削除します。履歴には残ります。よろしいですか？`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/datasets/${config.dataset}/rows`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          column: config.groupColumn,
          value: editing,
          rows: [],
          revision: baseRevision || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStale(Boolean(data.stale));
        setError(data.error ?? "削除に失敗しました");
        return;
      }
      setSaved(`${editing} を削除しました`);
      reset();
      onSaved?.();
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const no = editing || nextGroupNo || `${config.groupPrefix ?? "V"}${Date.now().toString(36)}`;
      const payload = filled.map((r, i) => {
        const line = String(i + 1);
        const row: Row = { ...header, ...r, [config.groupColumn]: no, [config.idColumn]: `${no}-${line}` };
        if (config.lineColumn) row[config.lineColumn] = line;
        for (const f of config.lines) if (f.input === "number" && !String(row[f.column] ?? "").trim()) row[f.column] = "0";
        return row;
      });
      const res = editing
        ? await fetch(`/api/datasets/${config.dataset}/rows`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              column: config.groupColumn,
              value: editing,
              rows: payload,
              revision: baseRevision || undefined,
            }),
          })
        : await fetch(`/api/datasets/${config.dataset}/rows`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows: payload }),
          });
      const data = await res.json();
      if (!res.ok) {
        setStale(Boolean(data.stale));
        setError(data.error ?? (editing ? "更新に失敗しました" : "登録に失敗しました"));
        return;
      }
      setSaved(`${no} を${editing ? "更新" : "登録"}しました（${payload.length}明細）`);
      reset();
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
      {}
      <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-2 py-1.5">
        <Search className="size-3.5 text-muted-foreground shrink-0" />
        <Input
          value={lookup}
          onChange={(e) => setLookup(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") recall(lookup);
          }}
          placeholder={`${config.groupColumn} を入力して呼び出す`}
          className="h-7 w-52 text-xs"
        />
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || !lookup.trim()} onClick={() => recall(lookup)}>
          呼び出す
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy || !lookup.trim()} onClick={() => recall(lookup, true)} title="金額を入れ替えて打ち消す記録を用意します">
          <Undo2 className="size-3.5" /> 打ち消しの記録を作る
        </Button>
        {editing && (
          <span className="ml-auto inline-flex items-center gap-2 text-xs">
            <span className="text-primary font-medium">{editing} を訂正中</span>
            <button onClick={reset} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5">
              <X className="size-3.5" /> やめる
            </button>
          </span>
        )}
      </div>

      {}
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-0.5">
          <span className="text-[10px] text-muted-foreground">{config.groupColumn}</span>
          <div className={
            "h-8 rounded-md border px-2 flex items-center text-xs tabular-nums " +
            (editing ? "border-primary bg-primary/10 font-medium" : "bg-muted/40")
          }>
            {editing || nextGroupNo || "自動採番"}
          </div>
        </div>
        {config.header.map((f) => (
          <div key={f.column} className="grid gap-0.5 min-w-32">
            <span className="text-[10px] text-muted-foreground">{f.label}{f.required && " *"}</span>
            {field(f, header[f.column] ?? "", (v) => setHeader((h) => ({ ...h, [f.column]: v })))}
          </div>
        ))}
      </div>

      {}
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
          対にした 2 列の合計が一致していません。一致するまで登録できません。
        </p>
      )}
      {missing && !unbalanced && <p className="text-xs text-muted-foreground">{missing === "明細を入力してください" ? missing : `${missing} は必須です`}</p>}
      {Object.entries(optionErrors ?? {}).map(([col, msg]) => (
        <p key={col} className="text-xs text-destructive inline-flex items-center gap-1">
          <AlertTriangle className="size-3.5" />
          「{labelOf(col)}」の選択肢を作れませんでした: {msg}
        </p>
      ))}
      {error && (
        <p className="text-xs text-destructive">
          {error}
          {stale && editing && (
            <button
              onClick={() => recall(editing)}
              className="ml-2 underline underline-offset-2 hover:opacity-70"
            >
              いまの内容を読み直す
            </button>
          )}
        </p>
      )}
      {saved && <p className="text-xs text-primary inline-flex items-center gap-1"><Check className="size-3.5" />{saved}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={submit} disabled={!canSave}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : editing ? <Save className="size-4" /> : <Plus className="size-4" />}
          {editing ? "更新" : "登録"}
        </Button>
        {editing && (
          <Button size="sm" variant="outline" onClick={removeGroup} disabled={busy}>
            <Trash2 className="size-4" /> この{config.groupColumn}を削除
          </Button>
        )}
        {editing && (
          <span className="text-xs text-muted-foreground">
            変更前の内容は履歴に残ります
          </span>
        )}
      </div>
    </div>
  );
}
