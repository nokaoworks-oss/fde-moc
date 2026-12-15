import { promises as fs } from "fs";
import path from "path";
import { dbDir, snapshotRoot, isDbOrWalFile } from "@/lib/storage/paths";
import { exportAllDatabases, closeAllConnections } from "@/lib/ontology/store";

export type Snapshot = {
  id: string;
  label: string;
  createdAt: string;
  bytes: number;
  files: number;
};

const KEEP = 30;

const META = "snapshot.json";

const exists = (p: string) => fs.stat(p).then(() => true, () => false);

function newId(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

const ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

async function snapshotPath(id: string): Promise<string> {
  if (!ID.test(id)) throw new Error(`スナップショットがありません: ${id}`);
  const root = await snapshotRoot();
  const abs = path.resolve(root, id);
  if (!abs.startsWith(root + path.sep)) throw new Error(`スナップショットがありません: ${id}`);
  return abs;
}

async function dbFiles(): Promise<string[]> {
  const dir = await dbDir();
  if (!(await exists(dir))) return [];
  const all = await fs.readdir(dir);
  return all.filter(isDbOrWalFile);
}

async function totalBytes(dir: string, files: string[]): Promise<number> {
  let n = 0;
  for (const f of files) n += (await fs.stat(path.join(dir, f))).size;
  return n;
}

export async function listSnapshots(): Promise<Snapshot[]> {
  const root = await snapshotRoot();
  if (!(await exists(root))) return [];
  const out: Snapshot[] = [];
  for (const id of await fs.readdir(root)) {
    const meta = path.join(root, id, META);
    if (!(await exists(meta))) continue;
    out.push(JSON.parse(await fs.readFile(meta, "utf8")) as Snapshot);
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

async function prune(): Promise<void> {
  const list = await listSnapshots();
  for (const s of list.slice(KEEP))
    await fs.rm(path.join(await snapshotRoot(), s.id), { recursive: true, force: true });
}

export async function createSnapshot(label: string): Promise<Snapshot> {
  const id = newId();
  const dst = path.join(await snapshotRoot(), id);
  const files = await exportAllDatabases(dst).catch(async (e) => {
    await fs.rm(dst, { recursive: true, force: true });
    throw e;
  });
  const snap: Snapshot = {
    id,
    label,
    createdAt: new Date().toISOString(),
    bytes: await totalBytes(dst, files),
    files: files.length,
  };
  await fs.writeFile(path.join(dst, META), JSON.stringify(snap, null, 2), "utf8");
  await prune();
  return snap;
}

export async function snapshotOnStartup(minIntervalHours = 6): Promise<void> {
  const last = (await listSnapshots())[0];
  if (last) {
    const age = Date.now() - new Date(last.createdAt).getTime();
    if (age < minIntervalHours * 3600_000) return;
  }
  await createSnapshot("起動時の自動バックアップ");
}

export async function restoreSnapshot(id: string): Promise<void> {
  const src = await snapshotPath(id);
  if (!(await exists(path.join(src, META)))) throw new Error(`スナップショットがありません: ${id}`);
  await createSnapshot("復元前の自動退避");
  await closeAllConnections();
  const dir = await dbDir();
  for (const f of await dbFiles()) await fs.rm(path.join(dir, f), { force: true });
  await fs.mkdir(dir, { recursive: true });
  for (const f of await fs.readdir(src)) {
    if (f === META) continue;
    await fs.copyFile(path.join(src, f), path.join(dir, f));
  }
}

export async function deleteSnapshot(id: string): Promise<void> {
  await fs.rm(await snapshotPath(id), { recursive: true, force: true });
}
