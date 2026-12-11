"use client";

import { useEffect, useState, useCallback, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Table2,
  Network,
  Workflow,
  BarChart3,
  Compass,
  Plug,
  GitBranch,
  Loader2,
  Trash2,
  GripVertical,
  Plus,
  Pencil,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Category =
  | "dataset" | "connection" | "pipeline"
  | "ontology" | "contour" | "workshop" | "lineage";

type RepoItem = {
  id: string;
  name: string;
  category: Category;
  href: string;
  meta?: string;
};

type RepoResponse = {
  items?: RepoItem[];
  foldersConfig?: { folders?: string[]; assignments?: Record<string, string> };
};

/** リポジトリの中身を取りに行くだけ（反映は呼び出し側）。 */
const fetchRepo = (): Promise<RepoResponse> =>
  fetch("/api/repository").then((r) => r.json());

type FolderNode = {
  name: string;
  path: string;
  children: FolderNode[];
};

const CAT_ICON: Record<Category, LucideIcon> = {
  dataset: Table2,
  connection: Plug,
  pipeline: Workflow,
  ontology: Network,
  contour: Compass,
  workshop: BarChart3,
  lineage: GitBranch,
};

const CAT_LABEL: Record<Category, string> = {
  dataset: "データセット",
  connection: "コネクション",
  pipeline: "パイプライン",
  ontology: "オントロジー",
  contour: "分析ボード",
  workshop: "ダッシュボード",
  lineage: "リネージ",
};

const DRAG_ITEM = "application/x-repo-item-id";
const DRAG_FOLDER = "application/x-repo-folder-path";

function buildTree(paths: string[]): FolderNode[] {
  const roots: FolderNode[] = [];
  const sorted = [...paths].sort((a, b) => a.localeCompare(b));
  const nodeMap = new Map<string, FolderNode>();

  for (const p of sorted) {
    const segments = p.split("/");
    const name = segments[segments.length - 1];
    const node: FolderNode = { name, path: p, children: [] };
    nodeMap.set(p, node);

    if (segments.length === 1) {
      roots.push(node);
    } else {
      const parentPath = segments.slice(0, -1).join("/");
      const parent = nodeMap.get(parentPath);
      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
  }
  return roots;
}

function allFolderPaths(nodes: FolderNode[]): string[] {
  const result: string[] = [];
  function walk(n: FolderNode) {
    result.push(n.path);
    n.children.forEach(walk);
  }
  nodes.forEach(walk);
  return result;
}

export function RepositoryView() {
  const router = useRouter();
  const [items, setItems] = useState<RepoItem[] | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  // 断られた理由を出すため。黙って戻ると「操作したのに変わらない」としか分からない
  const [error, setError] = useState("");

  // 取得（fetchRepo）と反映（apply）を分ける。効果の中で同期的に setState すると
  // 描画のあとにもう一度描画が走る（React の set-state-in-effect）
  const apply = useCallback((d: RepoResponse) => {
    setItems(d.items ?? []);
    setFolders(d.foldersConfig?.folders ?? []);
    setAssignments(d.foldersConfig?.assignments ?? {});
  }, []);
  const reload = useCallback(() => fetchRepo().then(apply), [apply]);

  useEffect(() => {
    fetchRepo().then(apply);
  }, [apply]);

  /**
   * フォルダの名前を変える。
   * 中身（配下のフォルダと、割り当てた定義）は一緒に動く。
   */
  async function handleRenameFolder(path: string, name: string) {
    if (!name.trim() || name.trim() === path.split("/").pop()) return;
    const res = await fetch("/api/repository/folders", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: path, name }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error ?? "フォルダの名前を変更できません");
    setError("");
    await reload();
  }

  function open(item: RepoItem) {
    router.push(item.href);
  }

  function handleCreateFolder(parent?: string) {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const fullPath = parent ? `${parent}/${trimmed}` : trimmed;
    if (folders.includes(fullPath)) return;
    setFolders((prev) => [...prev, fullPath].sort((a, b) => a.localeCompare(b)));
    setNewName("");
    fetch("/api/repository/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: fullPath }),
    });
  }

  function handleCreateSubfolder(parentPath: string, subName: string) {
    const trimmed = subName.trim();
    if (!trimmed) return;
    const fullPath = `${parentPath}/${trimmed}`;
    if (folders.includes(fullPath)) return;
    setFolders((prev) => [...prev, fullPath].sort((a, b) => a.localeCompare(b)));
    fetch("/api/repository/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: fullPath }),
    });
  }

  function handleDeleteFolder(name: string) {
    const prefix = name + "/";
    setFolders((prev) => prev.filter((f) => f !== name && !f.startsWith(prefix)));
    setAssignments((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (v === name || v.startsWith(prefix)) delete next[k];
      }
      return next;
    });
    fetch("/api/repository/folders", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
  }

  const handleAssign = useCallback((itemId: string, folder: string) => {
    setAssignments((prev) => {
      const next = { ...prev };
      if (folder) next[itemId] = folder;
      else delete next[itemId];
      return next;
    });
    fetch("/api/repository/folders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defPath: itemId, folder }),
    });
  }, []);

  const handleMoveFolder = useCallback(
    (sourcePath: string, targetParent: string) => {
      const name = sourcePath.split("/").pop()!;
      const newPath = targetParent ? `${targetParent}/${name}` : name;
      if (newPath === sourcePath) return;
      if (newPath.startsWith(sourcePath + "/")) return;

      setFolders((prev) => {
        const oldPrefix = sourcePath + "/";
        return prev
          .map((f) => {
            if (f === sourcePath) return newPath;
            if (f.startsWith(oldPrefix)) return newPath + f.slice(sourcePath.length);
            return f;
          })
          .sort((a, b) => a.localeCompare(b));
      });
      setAssignments((prev) => {
        const next = { ...prev };
        const oldPrefix = sourcePath + "/";
        for (const [k, v] of Object.entries(next)) {
          if (v === sourcePath) next[k] = newPath;
          else if (v.startsWith(oldPrefix)) next[k] = newPath + v.slice(sourcePath.length);
        }
        return next;
      });
      fetch("/api/repository/folders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: sourcePath, targetParent }),
      });
    },
    [],
  );

  const onDrop = useCallback(
    (e: DragEvent, targetFolder: string) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOverTarget(null);

      const folderPath = e.dataTransfer.getData(DRAG_FOLDER);
      if (folderPath) {
        const actualTarget = targetFolder === "__root__" ? "" : targetFolder;
        handleMoveFolder(folderPath, actualTarget);
        return;
      }

      const itemId = e.dataTransfer.getData(DRAG_ITEM);
      if (!itemId) return;
      const actualTarget = targetFolder === "__root__" ? "" : targetFolder;
      if ((assignments[itemId] ?? "") === actualTarget) return;
      handleAssign(itemId, actualTarget);
    },
    [assignments, handleAssign, handleMoveFolder],
  );

  const onDragOver = useCallback((e: DragEvent, target: string) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDragOverTarget(target);
  }, []);

  const onDragLeave = useCallback((e: DragEvent) => {
    e.stopPropagation();
    setDragOverTarget(null);
  }, []);

  const tree = buildTree(folders);
  const allPaths = allFolderPaths(tree);

  const itemsByFolder = new Map<string, RepoItem[]>();
  for (const p of folders) itemsByFolder.set(p, []);
  if (items) {
    for (const item of items) {
      const folder = assignments[item.id] ?? "";
      const list = itemsByFolder.get(folder) ?? [];
      list.push(item);
      itemsByFolder.set(folder, list);
    }
  }
  const unassigned = itemsByFolder.get("") ?? [];
  itemsByFolder.delete("");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">リポジトリ</h1>
        <p className="text-sm text-muted-foreground mt-1">
          作成したデータセット・設定・定義の一覧です。フォルダで業務ごとに整理できます。
        </p>
      </div>

      {!items ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : (
        <Card>
          <CardContent className="py-4 space-y-1">
            {error && <p className="mb-2 text-sm text-destructive">{error}</p>}
            {/* ルートフォルダ作成 */}
            <div className="flex items-center gap-2 mb-3 pb-3 border-b">
              <FolderPlus className="size-4 shrink-0 text-muted-foreground" />
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateFolder()}
                placeholder="新しいフォルダ名"
                className="h-7 text-xs flex-1 max-w-xs"
              />
              <Button size="sm" variant="outline" onClick={() => handleCreateFolder()} disabled={!newName.trim()}>
                追加
              </Button>
            </div>

            {/* フォルダツリー */}
            {tree.map((node) => (
              <RepoFolderNode
                key={node.path}
                node={node}
                  itemsByFolder={itemsByFolder}
                allPaths={allPaths}
                assignments={assignments}
                dragOverTarget={dragOverTarget}
                onOpen={open}
                onAssign={handleAssign}
                onDeleteFolder={handleDeleteFolder}
                onCreateSubfolder={handleCreateSubfolder}
                onRenameFolder={handleRenameFolder}
                onMoveFolder={handleMoveFolder}
                onDrop={onDrop}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
              />
            ))}

            {/* ルート直下（未整理） */}
            <div
              className={`min-h-[8px] rounded transition-colors ${
                dragOverTarget === "__root__" ? "bg-primary/10 ring-1 ring-primary/30" : ""
              }`}
              onDrop={(e) => onDrop(e, "")}
              onDragOver={(e) => onDragOver(e, "__root__")}
              onDragLeave={onDragLeave}
            >
              {unassigned.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  allPaths={allPaths}
                  currentFolder=""
                  onOpen={open}
                  onAssign={handleAssign}
                />
              ))}
            </div>

            {items.length === 0 && folders.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                まだアイテムがありません。データ取り込みやオントロジーから作成を始めてください。
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function RepoFolderNode({
  node,
  itemsByFolder,
  allPaths,
  assignments,
  dragOverTarget,
  onOpen,
  onAssign,
  onDeleteFolder,
  onCreateSubfolder,
  onRenameFolder,
  onMoveFolder,
  onDrop,
  onDragOver,
  onDragLeave,
}: {
  node: FolderNode;
  itemsByFolder: Map<string, RepoItem[]>;
  allPaths: string[];
  assignments: Record<string, string>;
  dragOverTarget: string | null;
  onOpen: (item: RepoItem) => void;
  onAssign: (itemId: string, folder: string) => void;
  onDeleteFolder: (name: string) => void;
  onCreateSubfolder: (parent: string, name: string) => void;
  onRenameFolder: (path: string, name: string) => void;
  onMoveFolder: (source: string, targetParent: string) => void;
  onDrop: (e: DragEvent, folder: string) => void;
  onDragOver: (e: DragEvent, target: string) => void;
  onDragLeave: (e: DragEvent) => void;
}) {
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [subName, setSubName] = useState("");
  // 名前を変えている最中は、その行の名前を入力欄にする（エクスプローラーと同じ）
  const [renaming, setRenaming] = useState(false);
  const [newFolderName, setNewFolderName] = useState(node.name);
  const isDragOver = dragOverTarget === node.path;
  const folderItems = itemsByFolder.get(node.path) ?? [];

  function submitSub() {
    if (!subName.trim()) return;
    onCreateSubfolder(node.path, subName.trim());
    setSubName("");
    setAdding(false);
  }

  function handleFolderDragStart(e: DragEvent) {
    e.stopPropagation();
    e.dataTransfer.setData(DRAG_FOLDER, node.path);
    e.dataTransfer.effectAllowed = "move";
  }

  return (
    <div
      className={`rounded transition-colors ${
        isDragOver ? "bg-primary/10 ring-1 ring-primary/30" : ""
      }`}
      onDrop={(e) => onDrop(e, node.path)}
      onDragOver={(e) => onDragOver(e, node.path)}
      onDragLeave={onDragLeave}
    >
      <div
        draggable
        onDragStart={handleFolderDragStart}
        className="flex items-center gap-1 group cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="size-3 shrink-0 text-muted-foreground/40 group-hover:text-muted-foreground/70" />
        {renaming ? (
          <div className="flex flex-1 items-center gap-1.5 py-1">
            <Folder className="size-4 shrink-0 text-primary" />
            <Input
              autoFocus
              value={newFolderName}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setRenaming(false);
                  onRenameFolder(node.path, newFolderName);
                }
                if (e.key === "Escape") {
                  setRenaming(false);
                  setNewFolderName(node.name);
                }
              }}
              onBlur={() => {
                setRenaming(false);
                onRenameFolder(node.path, newFolderName);
              }}
              className="h-6 text-xs flex-1 max-w-[200px]"
            />
          </div>
        ) : (
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex flex-1 items-center gap-1.5 rounded py-1.5 pr-2 text-left text-sm font-medium hover:bg-accent/50 transition-colors"
          >
            {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
            {open ? <FolderOpen className="size-4 shrink-0 text-primary" /> : <Folder className="size-4 shrink-0 text-primary" />}
            <span className="truncate">{node.name}</span>
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              {folderItems.length}
            </span>
          </button>
        )}
        <button
          onClick={() => { setNewFolderName(node.name); setRenaming(true); }}
          className="opacity-0 group-hover:opacity-100 rounded p-1 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-opacity"
          title="名前の変更"
        >
          <Pencil className="size-3" />
        </button>
        <button
          onClick={() => { setAdding(true); setOpen(true); }}
          className="opacity-0 group-hover:opacity-100 rounded p-1 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-opacity"
          title="サブフォルダを追加"
        >
          <Plus className="size-3" />
        </button>
        <button
          onClick={() => onDeleteFolder(node.path)}
          className="opacity-0 group-hover:opacity-100 rounded p-1 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-opacity"
          title="フォルダを削除"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
      {open && (
        <div style={{ paddingLeft: 14 }}>
          {/* サブフォルダ作成インライン */}
          {adding && (
            <div className="flex items-center gap-1.5 py-1">
              <FolderPlus className="size-3 shrink-0 text-muted-foreground" />
              <Input
                autoFocus
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitSub();
                  if (e.key === "Escape") { setAdding(false); setSubName(""); }
                }}
                onBlur={() => { if (!subName.trim()) setAdding(false); }}
                placeholder="サブフォルダ名"
                className="h-6 text-xs flex-1 max-w-[200px]"
              />
              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={submitSub} disabled={!subName.trim()}>
                作成
              </Button>
            </div>
          )}

          {/* 子フォルダ */}
          {node.children.map((child) => (
            <RepoFolderNode
              key={child.path}
              node={child}

              itemsByFolder={itemsByFolder}
              allPaths={allPaths}
              assignments={assignments}
              dragOverTarget={dragOverTarget}
              onOpen={onOpen}
              onAssign={onAssign}
              onDeleteFolder={onDeleteFolder}
              onCreateSubfolder={onCreateSubfolder}
              onRenameFolder={onRenameFolder}
              onMoveFolder={onMoveFolder}
              onDrop={onDrop}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
            />
          ))}

          {/* フォルダ内アイテム */}
          {folderItems.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              allPaths={allPaths}
              currentFolder={assignments[item.id] ?? ""}
              onOpen={onOpen}
              onAssign={onAssign}
            />
          ))}

          {folderItems.length === 0 && node.children.length === 0 && !adding && (
            <div className="py-2 pl-2 text-[11px] text-muted-foreground">
              {isDragOver ? "ここにドロップ" : "（空）"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ItemRow({
  item,
  allPaths,
  currentFolder,
  onOpen,
  onAssign,
}: {
  item: RepoItem;
  allPaths: string[];
  currentFolder: string;
  onOpen: (item: RepoItem) => void;
  onAssign: (itemId: string, folder: string) => void;
}) {
  const Icon = CAT_ICON[item.category];

  function handleDragStart(e: DragEvent) {
    e.dataTransfer.setData(DRAG_ITEM, item.id);
    e.dataTransfer.effectAllowed = "move";
  }

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      className="flex items-center gap-1 rounded py-1.5 px-2 text-xs group hover:bg-accent/30 transition-colors cursor-grab active:cursor-grabbing"
    >
      <GripVertical className="size-3 shrink-0 text-muted-foreground/40 group-hover:text-muted-foreground/70" />
      <button
        onClick={() => onOpen(item)}
        className="flex flex-1 items-center gap-2 min-w-0 text-left text-foreground/80 hover:text-foreground transition-colors"
      >
        <Icon className="size-3.5 shrink-0 text-primary/80" />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {/* 種別はアイコンでも分かる。幅が足りないときは名前を優先する
            （名前が読めないと、何が入っているフォルダなのか分からない） */}
        <span className="ml-auto hidden shrink-0 text-[10px] text-muted-foreground xl:inline">
          {CAT_LABEL[item.category]}
        </span>
        {item.meta && (
          <span className="shrink-0 text-[10px] text-muted-foreground/60">{item.meta}</span>
        )}
      </button>
      <select
        value={currentFolder}
        onChange={(e) => onAssign(item.id, e.target.value)}
        onClick={(e) => e.stopPropagation()}
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 h-6 rounded border bg-background px-1 text-[10px] text-muted-foreground shrink-0 max-w-[140px]"
      >
        <option value="">ルート</option>
        {allPaths.map((f) => (
          <option key={f} value={f}>{f}</option>
        ))}
      </select>
    </div>
  );
}
