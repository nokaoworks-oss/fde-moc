"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Database,
  Loader2,
  Trash2,
  Wand2,
  RefreshCw,
  Upload,
  Network,
  Key,
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Eye,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MaterializePanel } from "@/components/materialize-panel";
import { LockPanel } from "@/components/lock-panel";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardContent } from "@/components/ui/card";
import { TransformBuilder } from "@/components/transform-builder";
import { ObjectifyPanel } from "@/components/objectify-panel";
import { ColumnMappingDialog, type ColumnMismatch } from "@/components/column-mapping-dialog";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AttributeType } from "@/lib/ontology/schema";

type Column = { name: string; type: AttributeType };
type Meta = {
  id: string;
  name: string;
  columns: Column[];
  rowCount: number;
  createdAt: string;
  pipelineId?: string; // 有れば「派生（再計算可能）」、無ければ「取込元」
  keyColumn?: string; // 主キー列（登録時に確定＝不変）
  folder?: string; // 整理用フォルダのパス（"/" 区切り、空＝ルート）
};
type Detail = { meta: Meta; rows: Record<string, unknown>[] };

const TYPE_LABEL: Record<AttributeType, string> = {
  string: "文字列",
  number: "数値",
  date: "日付",
  boolean: "真偽",
  enum: "選択肢",
};

/**
 * 登録済みデータセットの一覧＋ビュー。取込で確定・登録したデータを永続的に確認する。
 * これらは後続のパイプライン加工・結合(JOIN)・ユニオンの対象になる（土台）。
 */
export function DatasetsView() {
  const [list, setList] = useState<Meta[] | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [acting, setActing] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [showObjectify, setShowObjectify] = useState(false);
  const [addError, setAddError] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "dataset" | "folder" | "root"; target: string } | null>(null);
  const [creating, setCreating] = useState<string | null>(null); // 新規フォルダ作成中の親パス（""=ルート, null=非作成）
  const [editingName, setEditingName] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<{ id: string; file: File; info: ColumnMismatch } | null>(
    null,
  );
  const replaceInput = useRef<HTMLInputElement>(null);
  const pendingReplaceId = useRef<string>("");
  const detailRef = useRef<HTMLDivElement>(null);

  async function loadList() {
    const [d, f] = await Promise.all([
      fetch("/api/datasets").then((r) => r.json()),
      fetch("/api/datasets/folders").then((r) => r.json()),
    ]);
    setList(d.datasets ?? []);
    setFolders(f.folders ?? []);
  }
  useEffect(() => {
    (async () => {
      const [d, f] = await Promise.all([
        fetch("/api/datasets").then((r) => r.json()),
        fetch("/api/datasets/folders").then((r) => r.json()),
      ]);
      const datasets: Meta[] = d.datasets ?? [];
      setList(datasets);
      setFolders(f.folders ?? []);
      // 他画面（リポジトリ等）から ?id= で来たら、そのデータセットのビューを開いてスクロール
      const id = new URLSearchParams(window.location.search).get("id");
      if (id && datasets.some((x) => x.id === id)) open(id, true);
    })().catch(() => {
      setList([]);
      setFolders([]);
    });
    // 初回マウントのみ実行（open は安定参照でないため依存に含めない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function scrollToDetail() {
    // レンダー確定後にスクロール（ダブルクリック・?id= 遷移時のみ）
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  // コンテキストメニューは画面クリックで閉じる
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menu]);

  async function createFolder(path: string) {
    await fetch("/api/datasets/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    });
    await loadList();
  }

  async function deleteFolder(path: string) {
    const res = await fetch(`/api/datasets/folders?path=${encodeURIComponent(path)}`, {
      method: "DELETE",
    });
    if (!res.ok) setNotice((await res.json()).error ?? "フォルダを削除できません");
    await loadList();
  }

  function triggerReplace(id: string) {
    pendingReplaceId.current = id;
    replaceInput.current?.click();
  }

  async function open(id: string, scroll = false) {
    setLoadingDetail(true);
    setShowObjectify(false);
    setAddError("");
    try {
      setDetail(await (await fetch(`/api/datasets/${id}`)).json());
    } finally {
      setLoadingDetail(false);
    }
    if (scroll) scrollToDetail(); // シングルクリックでは呼ばない＝スクロールしない
  }

  async function remove(id: string) {
    await fetch(`/api/datasets/${id}`, { method: "DELETE" });
    if (detail?.meta.id === id) setDetail(null);
    await loadList();
  }

  async function recompute(id: string) {
    setActing("再計算中…");
    try {
      await fetch(`/api/datasets/${id}/recompute`, { method: "POST" });
      await loadList();
      await open(id);
    } finally {
      setActing("");
    }
  }

  async function addRow(id: string, row: Record<string, string>): Promise<boolean> {
    setActing("追加・再計算中…");
    setAddError("");
    try {
      const res = await fetch(`/api/datasets/${id}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: [row] }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAddError(data.error ?? "行の追加に失敗しました");
        return false;
      }
      await loadList();
      await open(id);
      return true;
    } finally {
      setActing("");
    }
  }

  async function renameDset(id: string, name: string) {
    if (!name.trim()) return;
    setActing("名前変更中…");
    try {
      await fetch(`/api/datasets/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await loadList();
      await open(id);
    } finally {
      setActing("");
    }
  }

  async function moveFolder(id: string, folder: string) {
    setActing("フォルダ移動中…");
    try {
      await fetch(`/api/datasets/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder }),
      });
      await loadList();
      await open(id);
    } finally {
      setActing("");
    }
  }

  async function removeRow(id: string, rowid: number) {
    setActing("削除・再計算中…");
    try {
      await fetch(`/api/datasets/${id}/rows?rowid=${rowid}`, { method: "DELETE" });
      await loadList();
      await open(id);
    } finally {
      setActing("");
    }
  }

  /**
   * 取込ファイルでデータを差し替える。列名が一致しないときは黙って順番に倒さず、
   * 対応表を出して人に決めてもらう（mapping を付けて送り直す）。
   */
  async function replaceSource(id: string, file: File, mapping?: Record<string, string>) {
    setActing("差し替え・再計算中…");
    setNotice("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (mapping) fd.append("mapping", JSON.stringify(mapping));
      const res = await fetch(`/api/datasets/${id}`, { method: "PUT", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        mismatch?: ColumnMismatch;
      };
      if (!res.ok) {
        if (data.mismatch) {
          setMismatch({ id, file, info: data.mismatch });
          return;
        }
        setNotice(data.error ?? "差し替えに失敗しました");
        return;
      }
      setMismatch(null);
      await loadList();
      await open(id);
    } finally {
      setActing("");
      if (replaceInput.current) replaceInput.current.value = "";
    }
  }

  if (!list) return <div className="text-sm text-muted-foreground">読込中…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">データセット</h1>
          <p className="text-sm text-muted-foreground mt-1">
            データ取り込みで登録したデータ。パイプラインで加工して新しいデータセットやオントロジーを作れます。
          </p>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {notice}
          <button onClick={() => setNotice("")} className="hover:opacity-70">
            ×
          </button>
        </div>
      )}

      {showBuilder && (
        <TransformBuilder
          datasets={list}
          onSaved={() => {
            setShowBuilder(false);
            loadList();
          }}
          onClose={() => setShowBuilder(false)}
        />
      )}

      {list.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Database className="size-8 mx-auto mb-3 opacity-40" />
            登録済みのデータセットがありません。
            <br />
            「データ取り込み」でファイルを取り込み、スキーマを確定して登録してください。
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent
            className="py-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("id");
              if (id) moveFolder(id, ""); // ルートへ移動
            }}
            onContextMenu={(e) => {
              // 空きエリアの右クリック → ルートに新規フォルダ
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, kind: "root", target: "" });
            }}
          >
            {creating !== null && (
              <CreateFolderInline
                parent={creating}
                onCreate={(name) => {
                  createFolder(creating ? `${creating}/${name}` : name);
                  setCreating(null);
                }}
                onCancel={() => setCreating(null)}
              />
            )}
            <FolderTree
              node={buildFolderTree(list, folders, (a, b) => a.name.localeCompare(b.name))}
              depth={0}
              selectedId={detail?.meta.id}
              onOpen={open}
              onMove={moveFolder}
              onMenu={(x, y, kind, target) => setMenu({ x, y, kind, target })}
            />
            <p className="mt-2 px-1 text-[11px] text-muted-foreground">
              ダブルクリックで開く・ドラッグでフォルダへ移動・右クリックで操作メニュー
            </p>
          </CardContent>
        </Card>
      )}

      {/* コンテキストメニュー（右クリック） */}
      {menu && (
        <ContextMenu
          menu={menu}
          list={list}
          onOpen={(id) => open(id, true)}
          onRename={(id) => {
            open(id).then(() => {
              const ds = list.find((d) => d.id === id);
              if (ds) setEditingName(ds.name);
            });
          }}
          onObjectify={(id) => {
            open(id).then(() => setShowObjectify(true));
          }}
          onReplace={triggerReplace}
          onRecompute={recompute}
          onRemove={remove}
          onNewFolder={(parent) => setCreating(parent)}
          onDeleteFolder={deleteFolder}
        />
      )}

      {mismatch && (
        <ColumnMappingDialog
          mismatch={mismatch.info}
          fileName={mismatch.file.name}
          busy={acting !== ""}
          onApply={(m) => replaceSource(mismatch.id, mismatch.file, m)}
          onClose={() => setMismatch(null)}
        />
      )}

      {/* 差し替え用の隠しファイル入力（コンテキストメニューから起動） */}
      <input
        ref={replaceInput}
        type="file"
        accept=".csv,.tsv,.xlsx,.xls,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && pendingReplaceId.current) replaceSource(pendingReplaceId.current, f);
        }}
      />

      {loadingDetail && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> 読込中…
        </div>
      )}

      {detail && !loadingDetail && (
        <div ref={detailRef} className="space-y-4">
          {/* 選択中データセットからの主操作（他の操作は行の右クリックメニュー） */}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setShowBuilder(true)} disabled={!!acting}>
              <Wand2 className="size-4" /> パイプラインを作成
            </Button>
            {acting && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> {acting}
              </span>
            )}
          </div>

          {showObjectify && (
            <ObjectifyPanel
              key={detail.meta.id}
              datasetId={detail.meta.id}
              datasetName={detail.meta.name}
              columns={detail.meta.columns}
              onClose={() => setShowObjectify(false)}
            />
          )}

          {/* 確定（書き戻し）の宣言がある派生データセットにだけ出る */}
          <MaterializePanel datasetId={detail.meta.id} onDone={() => open(detail.meta.id)} />

          {/* 締め（編集ロック）は元データ側にだけ掛ける */}
          {detail.meta.pipelineId === undefined && (
            <LockPanel
              datasetId={detail.meta.id}
              datasetName={detail.meta.name}
              columns={detail.meta.columns}
            />
          )}

          <Card>
            <CardContent className="space-y-3 pt-5">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium flex items-center gap-1.5">
                  {editingName !== null ? (
                    <input
                      autoFocus
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          renameDset(detail.meta.id, editingName);
                          setEditingName(null);
                        }
                        if (e.key === "Escape") setEditingName(null);
                      }}
                      onBlur={() => {
                        if (editingName.trim() && editingName !== detail.meta.name)
                          renameDset(detail.meta.id, editingName);
                        setEditingName(null);
                      }}
                      className="h-7 rounded border bg-background px-2 text-sm font-medium"
                    />
                  ) : (
                    <>
                      <span
                        className="cursor-pointer hover:underline"
                        onDoubleClick={() => setEditingName(detail.meta.name)}
                        title="ダブルクリックで名前を変更"
                      >
                        {detail.meta.name}
                      </span>
                      <button
                        onClick={() => setEditingName(detail.meta.name)}
                        className="text-muted-foreground hover:text-foreground"
                        title="名前を変更"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    </>
                  )}
                  <span className="text-muted-foreground font-normal">
                    — {detail.meta.columns.length}列 / {detail.meta.rowCount}行
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <ExportButtons target={{ dataset: detail.meta.id }} formats={["csv", "xlsx"]} />
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Key className="size-3.5 text-primary" />
                    主キー:
                    <span className="font-medium text-foreground">
                      {detail.meta.keyColumn ?? detail.meta.columns[0]?.name}
                    </span>
                  </div>
                </div>
              </div>

              {detail.meta.rowCount > detail.rows.length && (
                <div className="text-xs text-muted-foreground">
                  先頭 {detail.rows.length} 行を表示（全 {detail.meta.rowCount} 行）
                </div>
              )}

              <div className="rounded-lg border overflow-auto max-h-[480px]">
                <Table>
                  <TableHeader className="sticky top-0 bg-muted z-10">
                    <TableRow>
                      {detail.meta.columns.map((c) => {
                        const isKey = c.name === detail.meta.keyColumn;
                        return (
                          <TableHead key={c.name} className="align-top py-2 min-w-[120px] h-auto">
                            <div className="flex flex-col gap-0.5">
                              <span className="flex items-center gap-1 text-xs font-medium text-foreground whitespace-nowrap">
                                {isKey && <Key className="size-3 text-primary shrink-0" />}
                                {c.name}
                              </span>
                              <Badge variant="secondary" className="text-[10px] w-fit">
                                {TYPE_LABEL[c.type]}
                              </Badge>
                            </div>
                          </TableHead>
                        );
                      })}
                      {detail.meta.pipelineId === undefined && <TableHead className="w-8 h-auto" />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.rows.map((r, i) => (
                      <TableRow key={i}>
                        {detail.meta.columns.map((c) => (
                          <TableCell key={c.name} className="whitespace-nowrap text-xs">
                            {String(r[c.name] ?? "")}
                          </TableCell>
                        ))}
                        {detail.meta.pipelineId === undefined && (
                          <TableCell className="w-8">
                            <button
                              onClick={() => removeRow(detail.meta.id, Number(r.__rowid))}
                              disabled={!!acting}
                              className="text-muted-foreground hover:text-destructive"
                              aria-label="行を削除"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {detail.meta.pipelineId === undefined && (
                <AddRowForm
                  columns={detail.meta.columns}
                  keyColumn={detail.meta.keyColumn ?? detail.meta.columns[0]?.name}
                  disabled={!!acting}
                  error={addError}
                  onAdd={(row) => addRow(detail.meta.id, row)}
                />
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

/** 手入力の行追加フォーム（取込元データセットのみ）。追加すると依存が連鎖再計算される。 */
function AddRowForm({
  columns,
  keyColumn,
  disabled,
  error,
  onAdd,
}: {
  columns: Column[];
  keyColumn?: string;
  disabled: boolean;
  error?: string;
  onAdd: (row: Record<string, string>) => Promise<boolean>;
}) {
  const [row, setRow] = useState<Record<string, string>>({});
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        {columns.map((c) => {
          const isKey = c.name === keyColumn;
          return (
            <label key={c.name} className="grid gap-1 text-xs">
              <span className={isKey ? "text-primary flex items-center gap-1" : "text-muted-foreground"}>
                {isKey && <Key className="size-3" />}
                {c.name}
                {isKey && " *（主キー）"}
              </span>
              <input
                value={row[c.name] ?? ""}
                onChange={(e) => setRow((r) => ({ ...r, [c.name]: e.target.value }))}
                className={
                  "h-8 w-32 rounded-md border bg-background px-2 text-xs " +
                  (isKey ? "border-primary/60" : "")
                }
              />
            </label>
          );
        })}
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || Object.values(row).every((v) => !v.trim())}
          onClick={async () => {
            const ok = await onAdd(row);
            if (ok) setRow({});
          }}
        >
          行を追加
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/* ---------- フォルダ構造（Windows 風） ---------- */

import { buildFolderTree, countItems, type FolderNode } from "@/lib/datasets/folder-tree";

type MenuCb = (x: number, y: number, kind: "dataset" | "folder", target: string) => void;

function FolderTree({
  node,
  depth,
  selectedId,
  onOpen,
  onMove,
  onMenu,
}: {
  node: FolderNode<Meta>;
  depth: number;
  selectedId?: string;
  onOpen: (id: string, scroll?: boolean) => void;
  onMove: (id: string, folder: string) => void;
  onMenu: MenuCb;
}) {
  return (
    <div>
      {node.folders.map((f) => (
        <FolderBranch key={f.path} node={f} depth={depth} selectedId={selectedId} onOpen={onOpen} onMove={onMove} onMenu={onMenu} />
      ))}
      {node.datasets.map((d) => (
        <DatasetRow key={d.id} d={d} depth={depth} selected={selectedId === d.id} onOpen={onOpen} onMenu={onMenu} />
      ))}
    </div>
  );
}

function FolderBranch({
  node,
  depth,
  selectedId,
  onOpen,
  onMove,
  onMenu,
}: {
  node: FolderNode<Meta>;
  depth: number;
  selectedId?: string;
  onOpen: (id: string, scroll?: boolean) => void;
  onMove: (id: string, folder: string) => void;
  onMenu: MenuCb;
}) {
  const [open, setOpen] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onMenu(e.clientX, e.clientY, "folder", node.path);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const id = e.dataTransfer.getData("id");
          if (id) onMove(id, node.path);
          setDragOver(false);
        }}
        style={{ paddingLeft: `${depth * 16 + 4}px` }}
        className={
          "flex w-full items-center gap-1.5 rounded py-1.5 pr-2 text-left text-sm font-medium hover:bg-accent/50 " +
          (dragOver ? "bg-primary/15 ring-1 ring-primary/40" : "")
        }
      >
        {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
        {open ? <FolderOpen className="size-4 shrink-0 text-primary" /> : <Folder className="size-4 shrink-0 text-primary" />}
        <span className="truncate">{node.name}</span>
        <span className="ml-1 text-[10px] font-normal text-muted-foreground">{countItems(node)}</span>
      </button>
      {open && <FolderTree node={node} depth={depth + 1} selectedId={selectedId} onOpen={onOpen} onMove={onMove} onMenu={onMenu} />}
    </div>
  );
}

function DatasetRow({
  d,
  depth,
  selected,
  onOpen,
  onMenu,
}: {
  d: Meta;
  depth: number;
  selected: boolean;
  onOpen: (id: string, scroll?: boolean) => void;
  onMenu: MenuCb;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => e.dataTransfer.setData("id", d.id)}
      onClick={() => onOpen(d.id)}
      onDoubleClick={() => onOpen(d.id, true)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(e.clientX, e.clientY, "dataset", d.id);
      }}
      style={{ paddingLeft: `${depth * 16 + 4}px`, userSelect: "none" }}
      title="ダブルクリックで開く"
      className={
        "flex cursor-pointer items-center gap-2 rounded py-1.5 pr-2 text-sm transition-colors " +
        (selected ? "bg-primary/10 text-foreground" : "hover:bg-accent/50")
      }
    >
      <Database className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{d.name}</span>
      <Badge variant="secondary" className="text-[10px] px-1 py-0 shrink-0">
        {d.pipelineId ? "派生" : "取込元"}
      </Badge>
      <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
        {d.columns.length}列 / {d.rowCount}行
      </span>
    </div>
  );
}

/** 右クリックのコンテキストメニュー（Windows 風の操作一覧）。 */
function ContextMenu({
  menu,
  list,
  onOpen,
  onRename,
  onObjectify,
  onReplace,
  onRecompute,
  onRemove,
  onNewFolder,
  onDeleteFolder,
}: {
  menu: { x: number; y: number; kind: "dataset" | "folder" | "root"; target: string };
  list: Meta[];
  onOpen: (id: string, scroll?: boolean) => void;
  onRename: (id: string) => void;
  onObjectify: (id: string) => void;
  onReplace: (id: string) => void;
  onRecompute: (id: string) => void;
  onRemove: (id: string) => void;
  onNewFolder: (parent: string) => void;
  onDeleteFolder: (path: string) => void;
}) {
  const item = (label: string, icon: ReactNode, fn: () => void, danger = false) => (
    <button
      onClick={fn}
      className={
        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-accent " +
        (danger ? "text-destructive" : "")
      }
    >
      {icon}
      {label}
    </button>
  );
  const ds = menu.kind === "dataset" ? list.find((d) => d.id === menu.target) : undefined;
  return (
    <div
      style={{ top: menu.y, left: menu.x }}
      className="fixed z-50 min-w-44 overflow-hidden rounded-md border bg-popover py-1 shadow-lg"
    >
      {menu.kind === "dataset" && ds && (
        <>
          {item("開く", <Eye className="size-3.5" />, () => onOpen(ds.id, true))}
          {item("名前を変更", <Pencil className="size-3.5" />, () => onRename(ds.id))}
          {item("オントロジー化", <Network className="size-3.5" />, () => onObjectify(ds.id))}
          {ds.pipelineId === undefined
            ? item("データを差し替え", <Upload className="size-3.5" />, () => onReplace(ds.id))
            : item("再計算", <RefreshCw className="size-3.5" />, () => onRecompute(ds.id))}
          <div className="my-1 border-t" />
          {item("削除", <Trash2 className="size-3.5" />, () => onRemove(ds.id), true)}
        </>
      )}
      {menu.kind === "folder" && (
        <>
          {item("新規サブフォルダ", <FolderPlus className="size-3.5" />, () => onNewFolder(menu.target))}
          <div className="my-1 border-t" />
          {item("フォルダを削除（空のみ）", <Trash2 className="size-3.5" />, () => onDeleteFolder(menu.target), true)}
        </>
      )}
      {menu.kind === "root" && (
        <>{item("新規フォルダ", <FolderPlus className="size-3.5" />, () => onNewFolder(""))}</>
      )}
    </div>
  );
}

/** 新規フォルダ作成のインライン入力（親パスの下に作る。"/" 区切りでネストも可）。 */
function CreateFolderInline({
  parent,
  onCreate,
  onCancel,
}: {
  parent: string;
  onCreate: (name: string) => void;
  onCancel: () => void;
}) {
  const [val, setVal] = useState("");
  const submit = () => {
    if (val.trim()) onCreate(val.trim());
    else onCancel();
  };
  return (
    <div className="mb-2 flex items-center gap-1.5 rounded-md border border-dashed bg-muted/30 px-2 py-1.5">
      <FolderPlus className="size-4 text-primary shrink-0" />
      {parent && <span className="text-[11px] text-muted-foreground">{parent}/</span>}
      <input
        autoFocus
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") onCancel();
        }}
        placeholder="新しいフォルダ名"
        className="h-7 w-44 rounded border bg-background px-2 text-xs"
      />
      <Button size="sm" className="h-7" onClick={submit}>
        作成
      </Button>
      <Button size="sm" variant="ghost" className="h-7" onClick={onCancel}>
        ×
      </Button>
    </div>
  );
}
