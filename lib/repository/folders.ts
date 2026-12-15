import { promises as fs } from "fs";
import path from "path";
import { defsDir, commitDefs } from "@/lib/branches/git";
import { repathMap, repathProblem, movedTo, renamedTo } from "@/lib/folders/path";

const foldersFile = async () => path.join(await defsDir(), "folders.json");

type FoldersConfig = {
  folders: string[];
  assignments: Record<string, string>;
};

export async function readFoldersConfig(): Promise<FoldersConfig> {
  try {
    const raw = JSON.parse(await fs.readFile(await foldersFile(), "utf8"));
    return {
      folders: Array.isArray(raw.folders) ? raw.folders : [],
      assignments:
        raw.assignments && typeof raw.assignments === "object"
          ? raw.assignments
          : {},
    };
  } catch {
    return { folders: [], assignments: {} };
  }
}

async function writeConfig(cfg: FoldersConfig): Promise<void> {
  await fs.writeFile(
    await foldersFile(),
    JSON.stringify(cfg, null, 2) + "\n",
    "utf8",
  );
  await commitDefs("リポジトリのフォルダ構成を更新");
}

let writeQueue: Promise<void> = Promise.resolve();

function mutate(fn: (cfg: FoldersConfig) => void): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    const cfg = await readFoldersConfig();
    fn(cfg);
    await writeConfig(cfg);
  });
  return writeQueue;
}

export function createFolder(name: string): Promise<void> {
  return mutate((cfg) => {
    const trimmed = name.trim();
    if (!trimmed || cfg.folders.includes(trimmed)) return;
    cfg.folders.push(trimmed);
    cfg.folders.sort((a, b) => a.localeCompare(b));
  });
}

export function deleteFolder(name: string): Promise<void> {
  return mutate((cfg) => {
    const prefix = name + "/";
    cfg.folders = cfg.folders.filter(
      (f) => f !== name && !f.startsWith(prefix),
    );
    for (const [k, v] of Object.entries(cfg.assignments)) {
      if (v === name || v.startsWith(prefix)) delete cfg.assignments[k];
    }
  });
}

export function moveFolder(sourcePath: string, targetParent: string): Promise<string | null> {
  return repathFolder(sourcePath, movedTo(sourcePath, targetParent));
}

export function renameFolder(sourcePath: string, newName: string): Promise<string | null> {
  return repathFolder(sourcePath, renamedTo(sourcePath, newName));
}

async function repathFolder(from: string, to: string): Promise<string | null> {
  const cfg = await readFoldersConfig();
  if (!cfg.folders.includes(from)) return "そのフォルダはありません。";
  const problem = repathProblem(from, to, cfg.folders);
  if (problem) return problem;
  const renames = repathMap(cfg.folders, from, to);
  if (renames.size === 0) return null;

  await mutate((c) => {
    c.folders = c.folders
      .map((f) => renames.get(f) ?? f)
      .sort((a, b) => a.localeCompare(b));
    for (const [k, v] of Object.entries(c.assignments)) {
      const renamed = renames.get(v);
      if (renamed !== undefined) c.assignments[k] = renamed;
    }
  });
  return null;
}

export function assignDefToFolder(
  defPath: string,
  folder: string,
): Promise<void> {
  return mutate((cfg) => {
    if (!folder) {
      delete cfg.assignments[defPath];
    } else {
      cfg.assignments[defPath] = folder;
    }
  });
}
