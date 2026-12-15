export type FolderNode<T> = {
  name: string;
  path: string;
  folders: FolderNode<T>[];
  datasets: T[];
};

export function buildFolderTree<T extends { folder?: string }>(
  list: T[],
  folderPaths: string[],
  sortKey: (a: T, b: T) => number = () => 0,
): FolderNode<T> {
  const root: FolderNode<T> = { name: "", path: "", folders: [], datasets: [] };
  const child = (parent: FolderNode<T>, name: string, path: string): FolderNode<T> => {
    let n = parent.folders.find((f) => f.name === name);
    if (!n) {
      n = { name, path, folders: [], datasets: [] };
      parent.folders.push(n);
    }
    return n;
  };
  const ensurePath = (folder: string): FolderNode<T> => {
    let cur = root;
    let path = "";
    for (const s of folder.split("/").map((x) => x.trim()).filter(Boolean)) {
      path = path ? `${path}/${s}` : s;
      cur = child(cur, s, path);
    }
    return cur;
  };
  for (const p of folderPaths) ensurePath(p);
  for (const d of list) ensurePath(d.folder ?? "").datasets.push(d);
  const sortRec = (n: FolderNode<T>) => {
    n.folders.sort((a, b) => a.name.localeCompare(b.name));
    n.datasets.sort(sortKey);
    n.folders.forEach(sortRec);
  };
  sortRec(root);
  return root;
}

export function countItems<T>(n: FolderNode<T>): number {
  return n.datasets.length + n.folders.reduce((s, f) => s + countItems(f), 0);
}

export function flattenDatasets<T>(n: FolderNode<T>): T[] {
  return [...n.folders.flatMap(flattenDatasets), ...n.datasets];
}
