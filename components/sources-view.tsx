"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, Play, Loader2, Pencil, FileSpreadsheet, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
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

type Attr = { name: string; label: string };
type Link = { name: string; label: string; to: string };
type Obj = { type: string; label: string; attributes: Attr[]; links: Link[] };
type Pipeline = {
  id: string;
  label: string;
  target: string;
  targetLabel: string;
  source: { kind: "csv" | "xlsx"; file: string; sheet?: string };
  idColumn: string;
  map: { attribute: string; column: string }[];
  linkMap: { link: string; column: string }[];
  fileFound: boolean;
  columns: string[];
  rowCount: number;
  preview: Record<string, unknown>[];
};
type FileItem = { file: string; usedBy: string | null; columns: string[]; sheets: string[] };
type Data = { pipelines: Pipeline[]; objects: Obj[]; files: FileItem[] };

type Draft = {
  id: string;
  label: string;
  target: string;
  source: { kind: "csv" | "xlsx"; file: string; sheet?: string };
  idColumn: string;
  map: { attribute: string; column: string }[];
  linkMap: { link: string; column: string }[];
};

const kindOf = (file: string): "csv" | "xlsx" =>
  /\.csv$/i.test(file) ? "csv" : "xlsx";

function autoMap(obj: Obj, columns: string[]) {
  const find = (label: string, name: string) =>
    columns.find(
      (c) => c === label || c.includes(label) || c.toLowerCase() === name,
    ) ?? "";
  const map = obj.attributes
    .map((a) => ({ attribute: a.name, column: find(a.label, a.name) }))
    .filter((m) => m.column);
  const linkMap = obj.links
    .map((l) => ({ link: l.name, column: find(l.label, l.name) }))
    .filter((m) => m.column);
  const idColumn =
    columns.find((c) => /id|ＩＤ/i.test(c)) ?? columns[0] ?? "";
  return { idColumn, map, linkMap };
}

export function SourcesView() {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function load() {
    setData(await (await fetch("/api/sources")).json());
  }
  useEffect(() => {
    fetch("/api/sources")
      .then((r) => r.json())
      .then(setData);
  }, []);

  const objOf = (type: string) => data?.objects.find((o) => o.type === type);
  const columnsFor = (d: Draft) =>
    data?.pipelines.find((p) => p.source.file === d.source.file)?.columns ??
    data?.files.find((f) => f.file === d.source.file)?.columns ??
    [];

  function editExisting(p: Pipeline) {
    setDraft({
      id: p.id,
      label: p.label,
      target: p.target,
      source: p.source,
      idColumn: p.idColumn,
      map: p.map,
      linkMap: p.linkMap,
    });
  }

  function startNew(file: FileItem, target: string) {
    const obj = objOf(target);
    if (!obj) return;
    const am = autoMap(obj, file.columns);
    setDraft({
      id: `pl_${target}`,
      label: `${obj.label}の取込`,
      target,
      source: { kind: kindOf(file.file), file: file.file, sheet: file.sheets[0] },
      idColumn: am.idColumn,
      map: am.map,
      linkMap: am.linkMap,
    });
  }

  const setCol = (attribute: string, column: string) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            map: [
              ...d.map.filter((m) => m.attribute !== attribute),
              ...(column ? [{ attribute, column }] : []),
            ],
          }
        : d,
    );
  const setLinkCol = (link: string, column: string) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            linkMap: [
              ...d.linkMap.filter((m) => m.link !== link),
              ...(column ? [{ link, column }] : []),
            ],
          }
        : d,
    );

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await fetch("/api/sources/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (res.ok) {
        setDraft(null);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      await fetch("/api/sources/upload", { method: "POST", body: fd });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function runIngest() {
    setBusy(true);
    try {
      await fetch("/api/bootstrap", { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="text-sm text-muted-foreground">読込中…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">取込（Sources）</h1>
          <p className="text-muted-foreground text-sm mt-1 max-w-2xl">
            ソースファイルを置き、列→属性のマッピングを宣言します。
            マッピングは定義(defs/pipelines)として保存され、コード変更は不要です。
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={busy}>
            <Upload className="size-4" /> ファイル追加
          </Button>
          <Button size="sm" onClick={runIngest} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            取込を実行
          </Button>
        </div>
      </div>

      {/* ファイル一覧 */}
      <div className="flex flex-wrap gap-2">
        {data.files.map((f) => (
          <span
            key={f.file}
            className="inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm"
          >
            <FileSpreadsheet className="size-4 text-muted-foreground" />
            {f.file}
            {f.usedBy ? (
              <Badge variant="secondary" className="text-[10px]">紐付済</Badge>
            ) : (
              <NewPipelineMenu objects={data.objects} onPick={(t) => startNew(f, t)} />
            )}
          </span>
        ))}
      </div>

      {/* パイプライン一覧 */}
      <div className="space-y-4">
        {data.pipelines.map((p) => (
          <Card key={p.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center justify-between">
                <span>
                  {p.targetLabel}
                  <span className="text-muted-foreground font-normal">
                    {" "}← {p.source.file}
                    {p.fileFound ? `（${p.rowCount}行）` : "（ファイル無し）"}
                  </span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => editExisting(p)}>
                  <Pencil className="size-3.5" /> マッピング編集
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {p.fileFound && p.preview.length > 0 ? (
                <PreviewTable columns={p.columns} rows={p.preview} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  ファイルが見つかりません。data/samples に置いてください。
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* マッピングエディタ（モーダル風オーバーレイ） */}
      {draft && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl max-h-[85vh] overflow-auto">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                マッピング: {objOf(draft.target)?.label} ← {draft.source.file}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="ID にする列">
                <ColSelect
                  value={draft.idColumn}
                  columns={columnsFor(draft)}
                  onChange={(v) => setDraft({ ...draft, idColumn: v })}
                />
              </Field>

              <div className="space-y-2">
                <div className="text-xs text-muted-foreground">属性 ← 列</div>
                {objOf(draft.target)?.attributes.map((a) => (
                  <Field key={a.name} label={a.label}>
                    <ColSelect
                      value={draft.map.find((m) => m.attribute === a.name)?.column ?? ""}
                      columns={columnsFor(draft)}
                      onChange={(v) => setCol(a.name, v)}
                    />
                  </Field>
                ))}
              </div>

              {(objOf(draft.target)?.links.length ?? 0) > 0 && (
                <div className="space-y-2">
                  <div className="text-xs text-muted-foreground">リンク（参照先ID） ← 列</div>
                  {objOf(draft.target)?.links.map((l) => (
                    <Field key={l.name} label={`${l.label}`}>
                      <ColSelect
                        value={draft.linkMap.find((m) => m.link === l.name)?.column ?? ""}
                        columns={columnsFor(draft)}
                        onChange={(v) => setLinkCol(l.name, v)}
                      />
                    </Field>
                  ))}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <Button size="sm" onClick={save} disabled={busy || !draft.idColumn}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  保存
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
                  キャンセル
                </Button>
                <span className="text-xs text-muted-foreground self-center">
                  保存後「取込を実行」で反映
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid grid-cols-3 items-center gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <div className="col-span-2">{children}</div>
    </label>
  );
}

function ColSelect({
  value,
  columns,
  onChange,
}: {
  value: string;
  columns: string[];
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full h-9 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">（なし）</option>
      {columns.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

function PreviewTable({
  columns,
  rows,
}: {
  columns: string[];
  rows: Record<string, unknown>[];
}) {
  return (
    <div className="rounded-lg border overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c} className="whitespace-nowrap text-xs">{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i}>
              {columns.map((c) => (
                <TableCell key={c} className="whitespace-nowrap text-xs">
                  {String(r[c] ?? "")}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NewPipelineMenu({
  objects,
  onPick,
}: {
  objects: Obj[];
  onPick: (target: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-[11px] text-primary"
      >
        <Plus className="size-3" /> 取込を作成
      </button>
      {open && (
        <div className="absolute z-50 mt-1 right-0 w-44 rounded-md border bg-popover shadow-lg max-h-64 overflow-auto">
          {objects.map((o) => (
            <button
              key={o.type}
              onClick={() => {
                onPick(o.type);
                setOpen(false);
              }}
              className="block w-full text-left px-3 py-1.5 text-sm hover:bg-accent"
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
