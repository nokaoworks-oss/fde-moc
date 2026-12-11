"use client";

import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";
import { Layers, Loader2, X } from "lucide-react";
import { generateId } from "@/lib/utils";

type Col = { name: string; type: string };
type Meta = { id: string; name: string; columns: Col[]; rowCount: number; viewId?: string };

/** 列名と型の組み合わせ。揃っていないデータセットは同じビューに混ぜられない。 */
const signature = (cs: Col[]) => cs.map((c) => `${c.name}:${c.type}`).sort().join("|");

/**
 * ビューを作る。
 *
 * ビューは **行をコピーしない**。元データセットの和集合を読むたびに合成するので、
 * 元が変われば次に読んだ瞬間に反映される（作り直しは要らない）。
 *
 * 元に選べるのは **列の揃ったデータセットだけ**。1 つ目を選んだ時点で、
 * 揃わないものは選択肢から外す ―― 混ぜられるかどうかを保存時まで伏せておくと、
 * 組み終わってから断られることになる。
 */
export function ViewBuilder({
  datasets,
  onSaved,
  onClose,
}: {
  datasets: Meta[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState("");
  const [sources, setSources] = useState<string[]>([]);
  const [primaryKey, setPrimaryKey] = useState<string[]>([]);
  const [resolveBy, setResolveBy] = useState<string[]>([]);
  const [deleteColumn, setDeleteColumn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ビューの上にビューは重ねられない
  const candidates = useMemo(() => datasets.filter((d) => !d.viewId), [datasets]);
  const first = candidates.find((d) => d.id === sources[0]);
  const want = first ? signature(first.columns) : null;
  const selectable = useMemo(
    () => (want === null ? candidates : candidates.filter((d) => signature(d.columns) === want)),
    [candidates, want],
  );
  const columns = first?.columns ?? [];

  function toggle(id: string) {
    setSources((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setPrimaryKey([]);
    setResolveBy([]);
    setDeleteColumn("");
  }

  async function save() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/defs/view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        view: {
          id: generateId("vw"),
          label: label.trim(),
          sources,
          primaryKey,
          resolveBy,
          ...(deleteColumn ? { deleteColumn } : {}),
        },
      }),
    });
    const json = await res.json().catch(() => ({ error: "保存に失敗しました" }));
    setBusy(false);
    if (!res.ok) {
      setError(json.error ?? "保存に失敗しました");
      return;
    }
    onSaved();
  }

  const canSave =
    label.trim().length > 0 &&
    sources.length > 0 &&
    (primaryKey.length === 0 || resolveBy.length > 0) &&
    (!deleteColumn || primaryKey.length > 0);

  return (
    <Card className="overflow-hidden py-0 gap-0">
      <div className="flex items-center gap-1.5 border-b bg-muted/40 px-3 py-1.5">
        <Layers className="size-3.5 text-muted-foreground" />
        <span className="text-[11px] font-medium tracking-wider text-muted-foreground">
          ビューを作る
        </span>
        <button className="ml-auto text-muted-foreground hover:text-foreground" onClick={onClose}>
          <X className="size-3.5" />
        </button>
      </div>
      <CardContent className="py-3 space-y-3">
        <p className="text-xs text-muted-foreground">
          元データセットの和集合を、読むたびに合成します。行はコピーしないので、
          元が変われば作り直さずに反映されます。パイプラインの入力には使えますが、出力にはできません。
        </p>

        <label className="block space-y-1">
          <span className="text-xs text-muted-foreground">ビュー名</span>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="売上_全店" />
        </label>

        <div className="space-y-1">
          <span className="text-xs text-muted-foreground">
            元データセット{want !== null && "（列が揃うものだけ出しています）"}
          </span>
          <div className="max-h-44 overflow-auto rounded-md border divide-y">
            {selectable.map((d) => (
              <label key={d.id} className="flex items-center gap-2 px-2 py-1.5 text-xs hover:bg-accent/40">
                <input
                  type="checkbox"
                  checked={sources.includes(d.id)}
                  onChange={() => toggle(d.id)}
                />
                <span className="flex-1 truncate">{d.name}</span>
                <span className="text-muted-foreground">{d.rowCount} 行</span>
              </label>
            ))}
            {selectable.length === 0 && (
              <div className="px-2 py-2 text-xs text-muted-foreground">
                データセットがありません。
              </div>
            )}
          </div>
        </div>

        {columns.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-3">
            <ColumnPicker
              label="主キー（空＝重複排除しない）"
              columns={columns}
              value={primaryKey}
              onChange={(v) => {
                setPrimaryKey(v);
                if (v.length === 0) {
                  setResolveBy([]);
                  setDeleteColumn("");
                }
              }}
            />
            <ColumnPicker
              label="どの行を残すか（値が大きいほう）"
              columns={columns}
              value={resolveBy}
              onChange={setResolveBy}
              disabled={primaryKey.length === 0}
            />
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">削除列（真なら除外）</span>
              <StyledSelect
                value={deleteColumn}
                onChange={setDeleteColumn}
                disabled={primaryKey.length === 0}
                options={[["", "（なし）"], ...columns.map((c) => [c.name, c.name] as [string, string])]}
              />
            </label>
          </div>
        )}

        {primaryKey.length > 0 && resolveBy.length === 0 && (
          <p className="text-xs text-destructive">
            重複排除するなら、どの行を残すかの根拠が要ります（決めないと、どれが残るか分からないまま件数だけ減ります）。
          </p>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex items-center gap-2">
          <Button size="sm" onClick={save} disabled={!canSave || busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Layers className="size-4" />}
            ビューを作る
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            やめる
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ColumnPicker({
  label,
  columns,
  value,
  onChange,
  disabled,
}: {
  label: string;
  columns: Col[];
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div
        className={`max-h-28 overflow-auto rounded-md border divide-y ${disabled ? "opacity-40 pointer-events-none" : ""}`}
      >
        {columns.map((c) => (
          <label key={c.name} className="flex items-center gap-2 px-2 py-1 text-xs hover:bg-accent/40">
            <input
              type="checkbox"
              checked={value.includes(c.name)}
              onChange={() =>
                onChange(value.includes(c.name) ? value.filter((x) => x !== c.name) : [...value, c.name])
              }
            />
            <span className="truncate">{c.name}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
