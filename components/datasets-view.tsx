"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Database,
  Loader2,
  Trash2,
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
import { Input } from "@/components/ui/input";
import { MaterializePanel } from "@/components/materialize-panel";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardContent } from "@/components/ui/card";
import { ObjectifyPanel } from "@/components/objectify-panel";
import { ColumnMappingDialog, type ColumnMismatch } from "@/components/column-mapping-dialog";
import { Badge } from "@/components/ui/badge";
import { IssueButton } from "@/components/issue-button";
import { DatasetTable } from "@/components/dataset-table";
import type { AttributeType } from "@/lib/ontology/schema";

type Column = { name: string; type: AttributeType };
type Meta = {
  id: string;
  name: string;
  columns: Column[];
  rowCount: number;
  createdAt: string;
  pipelineId?: string;
  keyColumn?: string;
  folder?: string;
};
type Detail = { meta: Meta; rows: Record<string, unknown>[] };

const TYPE_LABEL: Record<AttributeType, string> = {
  string: "文字列",
  number: "数値",
  date: "日付",
  boolean: "真偽",
  enum: "選択肢",
};

export function DatasetsView() {
  const [list, setList] = useState<Meta[] | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [acting, setActing] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [showObjectify, setShowObjectify] = useState(false);
  const [addError, setAddError] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "dataset" | "folder" | "root"; target: string } | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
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
      const id = new URLSearchParams(window.location.search).get("id");
      if (id && datasets.some((x) => x.id === id)) open(id, true);
    })().catch(() => {
      setList([]);
      setFolders([]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function scrollToDetail() {
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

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
    const url = `/api/datasets/folders?path=${encodeURIComponent(path)}`;
    const has = (await fetch(
      `/api/datasets/folders?contents=${encodeURIComponent(path)}`,
    ).then((r) => r.json())) as { datasets: number; folders: number };

    if (has.datasets > 0 || has.folders > 0) {
      setConfirmDelete({ path, ...has });
      return;
    }
    const res = await fetch(url, { method: "DELETE" });
    if (!res.ok) setNotice((await res.json()).error ?? "フォルダを削除できません");
    await loadList();
  }

  async function deleteFolderWithContents(path: string) {
    setConfirmDelete(null);
    const res = await fetch(
      `/api/datasets/folders?path=${encodeURIComponent(path)}&contents=move`,
      { method: "DELETE" },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setNotice(data.error ?? "フォルダを削除できません");
    else if (data.moved > 0)
      setNotice(`フォルダを削除し、${data.moved}件を 1 つ上へ移しました。`);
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
      setDetail(await (await fetch(`/api/datasets/${id}?limit=1`)).json());
    } finally {
      setLoadingDetail(false);
    }
    if (scroll) scrollToDetail();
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

  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    path: string;
    datasets: number;
    folders: number;
  } | null>(null);

  function pick(id: string, mod: { ctrl: boolean; shift: boolean }, order: string[]) {
    if (mod.shift && anchor) {
      const i = order.indexOf(anchor);
      const j = order.indexOf(id);
      if (i >= 0 && j >= 0) {
        setSelected(new Set(order.slice(Math.min(i, j), Math.max(i, j) + 1)));
        return;
      }
    }
    if (mod.ctrl) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setSelected(next);
      setAnchor(id);
      return;
    }
    setSelected(new Set([id]));
    setAnchor(id);
    void open(id);
  }

  const tree = buildFolderTree(list ?? [], folders, (a, b) => a.name.localeCompare(b.name));
  const order = flattenDatasets(tree).map((d) => d.id);

  async function repathFolder(source: string, body: { name?: string; parent?: string }) {
    const res = await fetch("/api/datasets/folders", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    setRenamingFolder(null);
    if (!res.ok) return setNotice(data.error ?? "フォルダを変更できません");
    await loadList();
  }

  async function moveFolder(ids: string[], folder: string) {
    if (ids.length === 0) return;
    setActing(ids.length > 1 ? `${ids.length}件を移動中…` : "フォルダ移動中…");
    try {
      for (const id of ids) {
        await fetch(`/api/datasets/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folder }),
        });
      }
      await loadList();
      await open(ids[ids.length - 1]);
    } finally {
      setActing("");
    }
  }

  function dragged(id: string): string[] {
    return selected.has(id) && selected.size > 1 ? [...selected] : [id];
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

  async function replaceSource(id: string, file: File, mapping?: Record<string, string>) {
    setActing("差し替え・再計算中…");
    setNotice("");
    try {
      const put = (confirmReplace: boolean) => {
        const fd = new FormData();
        fd.append("file", file);
        if (mapping) fd.append("mapping", JSON.stringify(mapping));
        if (confirmReplace) fd.append("confirmReplace", "1");
        return fetch(`/api/datasets/${id}`, { method: "PUT", body: fd });
      };
      type PutResult = { error?: string; mismatch?: ColumnMismatch; needsConfirm?: boolean };
      let res = await put(false);
      let data = (await res.json().catch(() => ({}))) as PutResult;
      if (res.status === 409 && data.needsConfirm && window.confirm(data.error ?? "")) {
        res = await put(true);
        data = (await res.json().catch(() => ({}))) as PutResult;
      }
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
        <IssueButton target="データセット" className="shrink-0" />
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {notice}
          <button onClick={() => setNotice("")} className="hover:opacity-70">
            ×
          </button>
        </div>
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
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelected(new Set());
            }}
            onDrop={(e) => {
              const ids = readDragIds(e.dataTransfer);
              if (ids.length) moveFolder(ids, "");
              const src = e.dataTransfer.getData("folder");
              if (src) repathFolder(src, { parent: "" });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, kind: "root", target: "" });
            }}
          >
            {}
            <div className="mb-1 flex justify-end">
              <Button size="sm" variant="ghost" onClick={() => setCreating("")}>
                <FolderPlus className="size-4" /> 新しいフォルダ
              </Button>
            </div>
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
              node={tree}
              depth={0}
              selectedId={detail?.meta.id}
              selected={selected}
              onPick={(id, mod) => pick(id, mod, order)}
              onDragIds={dragged}
              onOpen={open}
              onMove={moveFolder}
              onMoveFolder={(src, parent) => repathFolder(src, { parent })}
              renaming={renamingFolder}
              onRename={(path, name) => repathFolder(path, { name })}
              onCancelRename={() => setRenamingFolder(null)}
              onMenu={(x, y, kind, target) => setMenu({ x, y, kind, target })}
            />
            <p className="mt-2 px-1 text-[11px] text-muted-foreground">
              {selected.size > 1 ? `${selected.size} 件を選択中 ―― まとめてドラッグできます` : "クリックで選択（Ctrl で複数・Shift で範囲）・ダブルクリックで開く・ドラッグでフォルダへ移動・右クリックで名前の変更や削除"}
            </p>
          </CardContent>
        </Card>
      )}

      {}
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
          onRenameFolder={(path) => setRenamingFolder(path)}
          onDeleteFolder={deleteFolder}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4">
          <Card className="max-w-md">
            <CardContent className="space-y-3 py-5">
              <div className="text-sm font-medium">
                「{confirmDelete.path}」を削除しますか？
              </div>
              <p className="text-sm text-muted-foreground">
                このフォルダには
                {confirmDelete.folders > 0 && `サブフォルダ ${confirmDelete.folders} 個と`}
                データセット {confirmDelete.datasets} 件が入っています。
                <br />
                <strong>データセットは消えません。</strong>1 つ上のフォルダへ移ります。
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => deleteFolderWithContents(confirmDelete.path)}
                >
                  削除して移す
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                  やめる
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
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

      {}
      <input
        ref={replaceInput}
        type="file"
        accept=".csv,.tsv,.xlsx,.xls"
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
          {}
          <div className="flex flex-wrap items-center gap-2">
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

          {}
          <MaterializePanel datasetId={detail.meta.id} onDone={() => open(detail.meta.id)} />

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

              <DatasetTable
                key={detail.meta.id}
                datasetId={detail.meta.id}
                columns={detail.meta.columns}
                keyColumn={detail.meta.keyColumn}
                editable={detail.meta.pipelineId === undefined}
                version={detail}
                busy={!!acting}
                typeLabel={TYPE_LABEL}
                onRemoveRow={(rowid) => removeRow(detail.meta.id, rowid)}
              />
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

import {
  buildFolderTree,
  countItems,
  flattenDatasets,
  type FolderNode,
} from "@/lib/datasets/folder-tree";

type MenuCb = (x: number, y: number, kind: "dataset" | "folder", target: string) => void;

function readDragIds(dt: DataTransfer): string[] {
  const many = dt.getData("ids");
  if (many) {
    try {
      const v = JSON.parse(many) as unknown;
      if (Array.isArray(v)) return v.map((x) => String(x));
    } catch {
    }
  }
  const one = dt.getData("id");
  return one ? [one] : [];
}

type TreeProps = {
  node: FolderNode<Meta>;
  depth: number;
  selectedId?: string;
  selected: Set<string>;
  onPick: (id: string, mod: { ctrl: boolean; shift: boolean }) => void;
  onDragIds: (id: string) => string[];
  onOpen: (id: string, scroll?: boolean) => void;
  onMove: (ids: string[], folder: string) => void;
  onMoveFolder: (source: string, parent: string) => void;
  renaming: string | null;
  onRename: (path: string, name: string) => void;
  onCancelRename: () => void;
  onMenu: MenuCb;
};

function FolderTree({ node, depth, ...rest }: TreeProps) {
  return (
    <div>
      {node.folders.map((f) => (
        <FolderBranch key={f.path} node={f} depth={depth} {...rest} />
      ))}
      {node.datasets.map((d) => (
        <DatasetRow
          key={d.id}
          d={d}
          depth={depth}
          current={rest.selectedId === d.id}
          selected={rest.selected.has(d.id)}
          onPick={rest.onPick}
          onDragIds={rest.onDragIds}
          onOpen={rest.onOpen}
          onMenu={rest.onMenu}
        />
      ))}
    </div>
  );
}

function FolderBranch({ node, depth, ...rest }: TreeProps) {
  const { onMove, onMoveFolder, renaming, onRename, onCancelRename, onMenu } = rest;
  const [open, setOpen] = useState(true);
  const [dragOver, setDragOver] = useState(false);

  if (renaming === node.path)
    return (
      <div>
        <RenameFolderInline
          depth={depth}
          current={node.name}
          onSubmit={(name) => onRename(node.path, name)}
          onCancel={onCancelRename}
        />
        <FolderTree node={node} depth={depth + 1} {...rest} />
      </div>
    );

  return (
    <div>
      <button
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData("folder", node.path);
        }}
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
          const ids = readDragIds(e.dataTransfer);
          if (ids.length) onMove(ids, node.path);
          const src = e.dataTransfer.getData("folder");
          if (src) onMoveFolder(src, node.path);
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
      {open && <FolderTree node={node} depth={depth + 1} {...rest} />}
    </div>
  );
}

function DatasetRow({
  d,
  depth,
  current,
  selected,
  onPick,
  onDragIds,
  onOpen,
  onMenu,
}: {
  d: Meta;
  depth: number;
  current: boolean;
  selected: boolean;
  onPick: (id: string, mod: { ctrl: boolean; shift: boolean }) => void;
  onDragIds: (id: string) => string[];
  onOpen: (id: string, scroll?: boolean) => void;
  onMenu: MenuCb;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        const ids = onDragIds(d.id);
        if (ids.length > 1) e.dataTransfer.setData("ids", JSON.stringify(ids));
        else e.dataTransfer.setData("id", d.id);
      }}
      onClick={(e) => onPick(d.id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })}
      onDoubleClick={() => onOpen(d.id, true)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(e.clientX, e.clientY, "dataset", d.id);
      }}
      style={{ paddingLeft: `${depth * 16 + 4}px`, userSelect: "none" }}
      title="ダブルクリックで開く（Ctrl クリックで複数選択）"
      className={
        "flex cursor-pointer items-center gap-2 rounded py-1.5 pr-2 text-sm transition-colors " +
        (selected
          ? "bg-primary/20 text-foreground ring-1 ring-primary/40"
          : current
            ? "bg-primary/10 text-foreground"
            : "hover:bg-accent/50")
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
  onRenameFolder,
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
  onRenameFolder: (path: string) => void;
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
          {item("名前の変更", <Pencil className="size-3.5" />, () => onRenameFolder(menu.target))}
          {item("新規サブフォルダ", <FolderPlus className="size-3.5" />, () => onNewFolder(menu.target))}
          <div className="my-1 border-t" />
          {item("フォルダを削除", <Trash2 className="size-3.5" />, () => onDeleteFolder(menu.target), true)}
        </>
      )}
      {menu.kind === "root" && (
        <>{item("新規フォルダ", <FolderPlus className="size-3.5" />, () => onNewFolder(""))}</>
      )}
    </div>
  );
}

function RenameFolderInline({
  depth,
  current,
  onSubmit,
  onCancel,
}: {
  depth: number;
  current: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(current);
  return (
    <div style={{ paddingLeft: `${depth * 16 + 4}px` }} className="flex items-center gap-1.5 py-1">
      <Folder className="size-4 shrink-0 text-primary" />
      <Input
        autoFocus
        value={name}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onSubmit(name);
          if (e.key === "Escape") onCancel();
        }}
        onBlur={() => onSubmit(name)}
        className="h-7 max-w-56 text-sm"
      />
    </div>
  );
}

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
