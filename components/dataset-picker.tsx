"use client";

import { useEffect, useState } from "react";
import {
  Database,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buildFolderTree, countItems, type FolderNode } from "@/lib/datasets/folder-tree";

type DsMeta = {
  id: string;
  name: string;
  columns: { name: string; type: string }[];
  rowCount: number;
  pipelineId?: string;
  folder?: string;
};

/**
 * データセット選択用のフォルダツリー。
 * 取込元データセットのみ表示し、クリックで選択する。
 */
export function DatasetPicker({
  selectedId,
  onSelect,
}: {
  selectedId: string;
  onSelect: (ds: { id: string; name: string; columns: { name: string; type: string }[]; rowCount: number }) => void;
}) {
  const [datasets, setDatasets] = useState<DsMeta[]>([]);
  const [folders, setFolders] = useState<string[]>([]);

  useEffect(() => {
    Promise.all([
      fetch("/api/datasets").then((r) => r.json()),
      fetch("/api/datasets/folders").then((r) => r.json()),
    ]).then(([d, f]) => {
      const ds: DsMeta[] = (d.datasets ?? []).filter(
        (x: DsMeta) => x.pipelineId === undefined,
      );
      setDatasets(ds);
      setFolders(f.folders ?? []);
    }).catch(() => {});
  }, []);

  if (datasets.length === 0) {
    return (
      <div className="rounded-md border px-3 py-4 text-center text-xs text-muted-foreground">
        取込元のデータセットがありません
      </div>
    );
  }

  const tree = buildFolderTree(datasets, folders, (a, b) => a.name.localeCompare(b.name));

  return (
    <div className="rounded-md border px-1 py-1 max-h-[240px] overflow-auto">
      <PickerTree node={tree} depth={0} selectedId={selectedId} onSelect={onSelect} />
    </div>
  );
}

function PickerTree({
  node,
  depth,
  selectedId,
  onSelect,
}: {
  node: FolderNode<DsMeta>;
  depth: number;
  selectedId: string;
  onSelect: (ds: DsMeta) => void;
}) {
  return (
    <div>
      {node.folders.map((f) => (
        <PickerFolder key={f.path} node={f} depth={depth} selectedId={selectedId} onSelect={onSelect} />
      ))}
      {node.datasets.map((d) => (
        <button
          key={d.id}
          onClick={() => onSelect(d)}
          className={
            "flex w-full items-center gap-2 rounded py-1.5 pr-2 text-left text-sm transition-colors " +
            (selectedId === d.id ? "bg-primary/10 text-foreground" : "hover:bg-accent/50")
          }
          style={{ paddingLeft: `${depth * 16 + 4}px` }}
        >
          <Database className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{d.name}</span>
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
            {d.columns.length}列 / {d.rowCount}行
          </span>
        </button>
      ))}
    </div>
  );
}

function PickerFolder({
  node,
  depth,
  selectedId,
  onSelect,
}: {
  node: FolderNode<DsMeta>;
  depth: number;
  selectedId: string;
  onSelect: (ds: DsMeta) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{ paddingLeft: `${depth * 16 + 4}px` }}
        className="flex w-full items-center gap-1.5 rounded py-1.5 pr-2 text-left text-sm font-medium hover:bg-accent/50"
      >
        {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
        {open ? <FolderOpen className="size-4 shrink-0 text-primary" /> : <Folder className="size-4 shrink-0 text-primary" />}
        <span className="truncate">{node.name}</span>
        <Badge variant="secondary" className="text-[10px] ml-1">{countItems(node)}</Badge>
      </button>
      {open && <PickerTree node={node} depth={depth + 1} selectedId={selectedId} onSelect={onSelect} />}
    </div>
  );
}
