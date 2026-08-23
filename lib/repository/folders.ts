import { promises as fs } from "fs";
import path from "path";
import { defsDir, commitDefs } from "@/lib/branches/git";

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

export function moveFolder(
  sourcePath: string,
  targetParent: string,
): Promise<void> {
  return mutate((cfg) => {
    if (!cfg.folders.includes(sourcePath)) return;
    const name = sourcePath.split("/").pop()!;
    const newPath = targetParent ? `${targetParent}/${name}` : name;
    if (newPath === sourcePath) return;
    if (newPath.startsWith(sourcePath + "/")) return;
    if (cfg.folders.includes(newPath)) return;

    const oldPrefix = sourcePath + "/";
    const renames = new Map<string, string>();
    renames.set(sourcePath, newPath);
    for (const f of cfg.folders) {
      if (f.startsWith(oldPrefix)) {
        renames.set(f, newPath + f.slice(sourcePath.length));
      }
    }

    cfg.folders = cfg.folders
      .map((f) => renames.get(f) ?? f)
      .sort((a, b) => a.localeCompare(b));

    for (const [k, v] of Object.entries(cfg.assignments)) {
      const renamed = renames.get(v);
      if (renamed !== undefined) cfg.assignments[k] = renamed;
    }
  });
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
