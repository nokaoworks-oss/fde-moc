import { promises as fs } from "fs";
import path from "path";
import { dbDir, snapshotRoot } from "@/lib/storage/paths";
import { exportAllDatabases, closeAllConnections } from "@/lib/ontology/store";

/**
 * データの世代バックアップ（server専用）。
 *
 * 対象は DuckDB ファイル一式（コントロール＋全ブランチのデータ）。定義(defs)は Git が
 * 版管理しているのでここでは扱わない ― バックアップの責務を二重に持たせない。
 *
 * 方式はファイルコピー。DuckDB は単一ファイルなので、チェックポイントさえ挟めば
 * コピーがそのまま復元可能なスナップショットになる（外部サービス・追加依存ゼロ）。
 */

export type Snapshot = {
  id: string;
  label: string;
  createdAt: string;
  bytes: number;
  files: number;
};

/** 保持世代数。超えた分は古いものから捨てる（無限に増やさない）。 */
const KEEP = 30;

const META = "snapshot.json";

const exists = (p: string) => fs.stat(p).then(() => true, () => false);

/** スナップショットID＝作成時刻（ファイル名に使えるISO）。並べるとそのまま時系列になる。 */
function newId(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

/** newId() が作る形だけを id と認める（例 2026-12-06T08-30-29-950Z）。 */
const ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

/**
 * 受け取った id から置き場を決める（復元・削除の共通の入口）。
 *
 * 作業空間の分離は **物理パスだけ** で行っている（lib/storage/paths.ts）ので、
 * 連結する id を検証しないと分離そのものが無くなる。実際
 * `DELETE /api/backups?id=../../<他の作業空間>` で他社のデータを丸ごと消せた。
 * 形を課すのと、解決後のパスが置き場の下にあることの二重で確かめる
 * ―― 形の正規表現はいつか緩められるが、下の確認は緩められない。
 */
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
  return all.filter((f) => f.endsWith(".duckdb") || f.endsWith(".duckdb.wal"));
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

/** 古い世代を捨てる。 */
async function prune(): Promise<void> {
  const list = await listSnapshots();
  for (const s of list.slice(KEEP))
    await fs.rm(path.join(await snapshotRoot(), s.id), { recursive: true, force: true });
}

export async function createSnapshot(label: string): Promise<Snapshot> {
  const id = newId();
  const dst = path.join(await snapshotRoot(), id);
  // 途中で失敗した中途半端な世代を残さない（不完全なバックアップが一番たちが悪い）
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

/**
 * サーバ起動時の自動バックアップ。短時間に何度も再起動しても増えないよう間隔を空ける。
 * 「取り忘れる」のが人間なので、最低限の自動化はここで担保する。
 */
export async function snapshotOnStartup(minIntervalHours = 6): Promise<void> {
  const last = (await listSnapshots())[0];
  if (last) {
    const age = Date.now() - new Date(last.createdAt).getTime();
    if (age < minIntervalHours * 3600_000) return;
  }
  await createSnapshot("起動時の自動バックアップ");
}

/**
 * スナップショットへ戻す。戻す前に現状を必ず退避する（復元自体で失うものを作らない）。
 * 接続を閉じてファイルを差し替えるので、以後のアクセスで自動的に開き直される。
 */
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
