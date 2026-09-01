"use client";

import { useState } from "react";
import { Play, Save, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AttributeType, CompareOpName } from "@/lib/ontology/schema";
import { COMPARE_OPS } from "@/components/formula-editor";

type Column = { name: string; type: AttributeType };
type Meta = { id: string; name: string; columns: Column[]; rowCount: number };
type Op = "select" | "join" | "union" | "aggregate" | "cast";
type Where = { column: string; op: CompareOpName; value: string };
type OnKey = { left: string; right: string };
type SelCol = { source: string; name: string; include: boolean };
type AggFn = "count" | "sum" | "avg" | "min" | "max";
type Agg = { fn: AggFn; column: string; name: string };

const TYPE_LABEL: Record<AttributeType, string> = {
  string: "文字列",
  number: "数値",
  date: "日付",
  boolean: "真偽",
  enum: "選択肢",
};
const OPS: { value: Op; label: string }[] = [
  { value: "select", label: "加工（抽出・改名・絞込）" },
  { value: "join", label: "結合（JOIN）" },
  { value: "union", label: "ユニオン（縦積み）" },
  { value: "aggregate", label: "集計（GROUP BY）" },
  { value: "cast", label: "型変換" },
];
const CAST_TYPES: { value: AttributeType; label: string }[] = [
  { value: "string", label: "文字列" },
  { value: "number", label: "数値" },
  { value: "date", label: "日付" },
  { value: "boolean", label: "真偽" },
];
const FNS: { value: AggFn; label: string }[] = [
  { value: "count", label: "件数" },
  { value: "sum", label: "合計" },
  { value: "avg", label: "平均" },
  { value: "min", label: "最小" },
  { value: "max", label: "最大" },
];

/**
 * 変換ビルダー: 登録済みデータセットを 加工/結合/ユニオン し、プレビューして
 * 新しいデータセットとして保存する。結果もデータセットなので連鎖＝パイプラインになる。
 */
export function TransformBuilder({
  datasets,
  onSaved,
  onClose,
}: {
  datasets: Meta[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [op, setOp] = useState<Op>("select");

  // select
  const [source, setSource] = useState("");
  const [selCols, setSelCols] = useState<SelCol[]>([]);
  const [where, setWhere] = useState<Where[]>([]);
  const [match, setMatch] = useState<"all" | "any">("all");
  // join
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [kind, setKind] = useState<"inner" | "left">("inner");
  const [on, setOn] = useState<OnKey[]>([{ left: "", right: "" }]);
  // union
  const [unionIds, setUnionIds] = useState<string[]>([]);
  // aggregate
  const [aggSource, setAggSource] = useState("");
  const [groupBy, setGroupBy] = useState<string[]>([]);
  const [aggs, setAggs] = useState<Agg[]>([{ fn: "count", column: "", name: "件数" }]);
  // cast
  const [castSource, setCastSource] = useState("");
  const [castTypes, setCastTypes] = useState<Record<string, AttributeType>>({});

  const [preview, setPreview] = useState<{ columns: Column[]; rows: Record<string, unknown>[] } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const colsOf = (id: string) => datasets.find((d) => d.id === id)?.columns ?? [];

  function pickSource(id: string) {
    setSource(id);
    setSelCols(colsOf(id).map((c) => ({ source: c.name, name: c.name, include: true })));
    setWhere([]);
    setPreview(null);
  }

  function buildSpec(): unknown | null {
    setError("");
    if (op === "select") {
      const columns = selCols.filter((c) => c.include).map((c) => ({ source: c.source, name: c.name }));
      if (!source || columns.length === 0) {
        setError("データセットと、残す列を1つ以上選んでください");
        return null;
      }
      // 値を見ない演算子（空/空でない）は値が無くても成立する
      return {
        op,
        source,
        columns,
        match,
        where: where.filter(
          (w) => w.column && (w.value !== "" || w.op === "empty" || w.op === "notEmpty"),
        ),
      };
    }
    if (op === "join") {
      const keys = on.filter((o) => o.left && o.right);
      if (!left || !right || keys.length === 0) {
        setError("左右のデータセットと、結合キーを1組以上指定してください");
        return null;
      }
      return { op, left, right, kind, on: keys };
    }
    if (op === "cast") {
      const ds = datasets.find((d) => d.id === castSource);
      const casts = ds
        ? ds.columns
            .filter((c) => castTypes[c.name] && castTypes[c.name] !== c.type)
            .map((c) => ({ column: c.name, type: castTypes[c.name] }))
        : [];
      if (!castSource || casts.length === 0) {
        setError("データセットと、変更する型を1つ以上選んでください");
        return null;
      }
      return { op, source: castSource, casts };
    }
    if (op === "aggregate") {
      const aggregations = aggs
        .filter((a) => a.name && (a.fn === "count" || a.column))
        .map((a) => (a.column ? { fn: a.fn, name: a.name, column: a.column } : { fn: a.fn, name: a.name }));
      if (!aggSource || aggregations.length === 0) {
        setError("対象データセットと、集計を1つ以上指定してください");
        return null;
      }
      return { op, source: aggSource, groupBy, aggregations };
    }
    if (unionIds.length < 2) {
      setError("ユニオンするデータセットを2つ以上選んでください");
      return null;
    }
    return { op, sources: unionIds };
  }

  async function run(saveName?: string) {
    const spec = buildSpec();
    if (!spec) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/datasets/transform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saveName ? { spec, name: saveName } : { spec }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "パイプラインの実行に失敗しました");
        return;
      }
      if (saveName) onSaved();
      else setPreview(data);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-primary/40">
      <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm">パイプライン（加工・結合・ユニオン・集計・型変換）</CardTitle>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="閉じる">
          <X className="size-4" />
        </button>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 操作選択 */}
        <div className="flex flex-wrap gap-2">
          {OPS.map((o) => (
            <button
              key={o.value}
              onClick={() => {
                setOp(o.value);
                setPreview(null);
              }}
              className={
                "rounded-full border px-3 py-1 text-sm transition-colors " +
                (op === o.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "text-muted-foreground hover:text-foreground")
              }
            >
              {o.label}
            </button>
          ))}
        </div>

        {op === "select" && (
          <div className="space-y-3">
            <Field label="対象データセット">
              <DatasetSelect datasets={datasets} value={source} onChange={pickSource} />
            </Field>
            {source && (
              <>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">残す列 / 改名</div>
                  <div className="rounded-lg border divide-y">
                    {selCols.map((c, i) => (
                      <div key={c.source} className="flex items-center gap-3 px-3 py-1.5">
                        <input
                          type="checkbox"
                          checked={c.include}
                          onChange={(e) =>
                            setSelCols((cs) => cs.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))
                          }
                        />
                        <span className="text-xs text-muted-foreground w-40 truncate">{c.source}</span>
                        <span className="text-xs text-muted-foreground">→</span>
                        <Input
                          value={c.name}
                          disabled={!c.include}
                          onChange={(e) =>
                            setSelCols((cs) => cs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                          }
                          className="h-7 text-xs max-w-48"
                        />
                      </div>
                    ))}
                  </div>
                </div>
                <FilterEditor columns={colsOf(source)} where={where} setWhere={setWhere} match={match} setMatch={setMatch} />
              </>
            )}
          </div>
        )}

        {op === "join" && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="左データセット">
                <DatasetSelect datasets={datasets} value={left} onChange={(v) => { setLeft(v); setPreview(null); }} />
              </Field>
              <Field label="右データセット">
                <DatasetSelect datasets={datasets} value={right} onChange={(v) => { setRight(v); setPreview(null); }} />
              </Field>
            </div>
            <Field label="結合の種類">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as "inner" | "left")}
                className="h-9 rounded-md border bg-background px-2 text-sm"
              >
                <option value="inner">内部結合（両方に一致）</option>
                <option value="left">左外部結合（左を全件残す）</option>
              </select>
            </Field>
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">結合キー（左 = 右）</div>
              {on.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <ColSelect columns={colsOf(left)} value={o.left} onChange={(v) => setOn((os) => os.map((x, j) => (j === i ? { ...x, left: v } : x)))} />
                  <span className="text-xs text-muted-foreground">=</span>
                  <ColSelect columns={colsOf(right)} value={o.right} onChange={(v) => setOn((os) => os.map((x, j) => (j === i ? { ...x, right: v } : x)))} />
                  <button onClick={() => setOn((os) => os.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive" aria-label="削除">
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              <button onClick={() => setOn((os) => [...os, { left: "", right: "" }])} className="inline-flex items-center gap-1 text-xs text-primary">
                <Plus className="size-3" /> キーを追加
              </button>
            </div>
          </div>
        )}

        {op === "union" && (
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">ユニオンするデータセット（2つ以上・列名で整列）</div>
            <div className="flex flex-wrap gap-2">
              {datasets.map((d) => {
                const on = unionIds.includes(d.id);
                return (
                  <button
                    key={d.id}
                    onClick={() => {
                      setUnionIds((ids) => (on ? ids.filter((x) => x !== d.id) : [...ids, d.id]));
                      setPreview(null);
                    }}
                    className={
                      "rounded-md border px-2.5 py-1.5 text-sm " +
                      (on ? "bg-primary text-primary-foreground border-primary" : "text-muted-foreground")
                    }
                  >
                    {d.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {op === "aggregate" && (
          <div className="space-y-3">
            <Field label="対象データセット">
              <DatasetSelect
                datasets={datasets}
                value={aggSource}
                onChange={(v) => {
                  setAggSource(v);
                  setGroupBy([]);
                  setAggs([{ fn: "count", column: "", name: "件数" }]);
                  setPreview(null);
                }}
              />
            </Field>
            {aggSource && (
              <>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">グループ化する列（任意・未選択なら全体で1行）</div>
                  <div className="flex flex-wrap gap-2">
                    {colsOf(aggSource).map((c) => {
                      const on = groupBy.includes(c.name);
                      return (
                        <button
                          key={c.name}
                          onClick={() =>
                            setGroupBy((gs) => (on ? gs.filter((x) => x !== c.name) : [...gs, c.name]))
                          }
                          className={
                            "rounded-md border px-2.5 py-1 text-xs " +
                            (on ? "bg-primary text-primary-foreground border-primary" : "text-muted-foreground")
                          }
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">集計（合計/平均/最小/最大は数値列が対象）</div>
                  {aggs.map((a, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <select
                        value={a.fn}
                        onChange={(e) => setAggs((as) => as.map((x, j) => (j === i ? { ...x, fn: e.target.value as AggFn } : x)))}
                        className="h-8 rounded-md border bg-background px-2 text-xs"
                      >
                        {FNS.map((f) => (
                          <option key={f.value} value={f.value}>{f.label}</option>
                        ))}
                      </select>
                      {a.fn === "count" ? (
                        <span className="text-xs text-muted-foreground w-40">（全行）</span>
                      ) : (
                        <ColSelect columns={colsOf(aggSource)} value={a.column} onChange={(v) => setAggs((as) => as.map((x, j) => (j === i ? { ...x, column: v } : x)))} />
                      )}
                      <span className="text-xs text-muted-foreground">→</span>
                      <Input value={a.name} onChange={(e) => setAggs((as) => as.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="出力名" className="h-8 text-xs max-w-40" />
                      <button onClick={() => setAggs((as) => as.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive" aria-label="削除">
                        <X className="size-3.5" />
                      </button>
                    </div>
                  ))}
                  <button onClick={() => setAggs((as) => [...as, { fn: "sum", column: "", name: "" }])} className="inline-flex items-center gap-1 text-xs text-primary">
                    <Plus className="size-3" /> 集計を追加
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {op === "cast" && (
          <div className="space-y-3">
            <Field label="対象データセット">
              <DatasetSelect
                datasets={datasets}
                value={castSource}
                onChange={(v) => {
                  setCastSource(v);
                  const ds = datasets.find((d) => d.id === v);
                  setCastTypes(Object.fromEntries((ds?.columns ?? []).map((c) => [c.name, c.type])));
                  setPreview(null);
                }}
              />
            </Field>
            {castSource && (
              <div className="space-y-1">
                <div className="text-xs text-muted-foreground">列の型（変更した列だけ変換されます。変換できない値は空になります）</div>
                <div className="rounded-lg border divide-y">
                  {(datasets.find((d) => d.id === castSource)?.columns ?? []).map((c) => (
                    <div key={c.name} className="flex items-center gap-3 px-3 py-1.5">
                      <span className="text-xs w-40 truncate">{c.name}</span>
                      <span className="text-xs text-muted-foreground w-16">{TYPE_LABEL[c.type]}</span>
                      <span className="text-xs text-muted-foreground">→</span>
                      <select
                        value={castTypes[c.name] ?? c.type}
                        onChange={(e) =>
                          setCastTypes((m) => ({ ...m, [c.name]: e.target.value as AttributeType }))
                        }
                        className="h-7 rounded-md border bg-background px-2 text-xs"
                      >
                        {CAST_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {/* 実行 */}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => run()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            プレビュー
          </Button>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="保存名" className="h-9 max-w-56" />
          <Button size="sm" onClick={() => run(name.trim())} disabled={busy || !name.trim()}>
            <Save className="size-4" /> データセットとして保存
          </Button>
        </div>

        {/* プレビュー結果 */}
        {preview && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {preview.columns.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs">
                  {c.name}
                  <Badge variant="secondary" className="text-[10px]">{TYPE_LABEL[c.type]}</Badge>
                </span>
              ))}
            </div>
            <div className="rounded-lg border overflow-x-auto max-h-80">
              <Table>
                <TableHeader>
                  <TableRow>
                    {preview.columns.map((c) => (
                      <TableHead key={c.name} className="whitespace-nowrap text-xs">{c.name}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((r, i) => (
                    <TableRow key={i}>
                      {preview.columns.map((c) => (
                        <TableCell key={c.name} className="whitespace-nowrap text-xs">{String(r[c.name] ?? "")}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">プレビュー {preview.rows.length} 行。保存すると全件が新しいデータセットになります。</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </label>
  );
}

function DatasetSelect({
  datasets,
  value,
  onChange,
}: {
  datasets: Meta[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">（選択）</option>
      {datasets.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}（{d.rowCount}行）
        </option>
      ))}
    </select>
  );
}

function ColSelect({
  columns,
  value,
  onChange,
}: {
  columns: Column[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 rounded-md border bg-background px-2 text-xs"
    >
      <option value="">（列）</option>
      {columns.map((c) => (
        <option key={c.name} value={c.name}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

function FilterEditor({
  columns,
  where,
  setWhere,
  match,
  setMatch,
}: {
  columns: Column[];
  where: Where[];
  setWhere: React.Dispatch<React.SetStateAction<Where[]>>;
  match: "all" | "any";
  setMatch: (m: "all" | "any") => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <div className="text-xs text-muted-foreground">行フィルタ（任意）</div>
        {where.length > 1 && (
          <select
            value={match}
            onChange={(e) => setMatch(e.target.value as "all" | "any")}
            className="h-7 rounded-md border bg-background px-1 text-xs"
          >
            <option value="all">すべて（かつ）</option>
            <option value="any">いずれか（または）</option>
          </select>
        )}
      </div>
      {where.map((w, i) => (
        <div key={i} className="flex items-center gap-2">
          <ColSelect columns={columns} value={w.column} onChange={(v) => setWhere((ws) => ws.map((x, j) => (j === i ? { ...x, column: v } : x)))} />
          <select
            value={w.op}
            onChange={(e) => setWhere((ws) => ws.map((x, j) => (j === i ? { ...x, op: e.target.value as Where["op"] } : x)))}
            className="h-8 rounded-md border bg-background px-2 text-xs"
          >
            {COMPARE_OPS.map(([op, label]) => (
              <option key={op} value={op}>{label}</option>
            ))}
          </select>
          {w.op === "empty" || w.op === "notEmpty" ? (
            <span className="text-xs text-muted-foreground max-w-40">値は不要</span>
          ) : (
            <Input value={w.value} onChange={(e) => setWhere((ws) => ws.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="値" className="h-8 text-xs max-w-40" />
          )}
          <button onClick={() => setWhere((ws) => ws.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive" aria-label="削除">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      <button onClick={() => setWhere((ws) => [...ws, { column: "", op: "eq", value: "" }])} className="inline-flex items-center gap-1 text-xs text-primary">
        <Plus className="size-3" /> 条件を追加
      </button>
    </div>
  );
}
