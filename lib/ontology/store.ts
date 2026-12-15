import { promises as fs } from "fs";
import path from "path";
import { AsyncLocalStorage } from "async_hooks";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { currentBranch, DEFAULT_BRANCH } from "@/lib/branches/context";
import {
  dbDir,
  CONTROL_DB,
  branchDbFile,
  isControlDb,
  isDbFile,
} from "@/lib/storage/paths";

export type StoredObject = { id: string; attrs: Record<string, unknown> };
export type StoredLink = {
  from_type: string;
  from_id: string;
  name: string;
  to_type: string;
  to_id: string;
};

const controlDbPath = async () => path.join(await dbDir(), CONTROL_DB);

async function dataDbPath(branch: string): Promise<string> {
  return path.join(await dbDir(), branchDbFile(branch));
}

const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sqlId = (s: string) => `"${s.replace(/"/g, '""')}"`;

type Handle = { instance: DuckDBInstance; conn: DuckDBConnection };

const g = globalThis as unknown as {
  __fdemocDbs?: Map<string, Promise<Handle>>;
};

function handles(): Map<string, Promise<Handle>> {
  if (!g.__fdemocDbs) g.__fdemocDbs = new Map();
  return g.__fdemocDbs;
}

async function open(file: string): Promise<Handle> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const instance = await DuckDBInstance.create(file);
  return { instance, conn: await instance.connect() };
}

async function copyDatabase(c: DuckDBConnection, toFile: string): Promise<void> {
  const r = await c.run("select current_database() as d");
  const src = String(((await r.getRowObjects())[0] as { d: string }).d);
  await c.run(`attach ${sqlStr(toFile)} as "__fork"`);
  try {
    await c.run(`copy from database ${sqlId(src)} to "__fork"`);
  } finally {
    await c.run(`detach "__fork"`);
  }
}

function cached(file: string, init?: (c: DuckDBConnection) => Promise<void>) {
  const m = handles();
  let p = m.get(file);
  if (!p) {
    p = (async () => {
      const h = await open(file);
      await init?.(h.conn);
      return h;
    })();
    m.set(file, p);
  }
  return p;
}

async function initData(conn: DuckDBConnection): Promise<void> {
  await conn.run(
    `create table if not exists objects (
       type varchar, id varchar, attrs varchar,
       primary key (type, id)
     )`,
  );
  await conn.run(
    `create table if not exists links (
       from_type varchar, from_id varchar, name varchar,
       to_type varchar, to_id varchar
     )`,
  );
}

export async function getDataConnection(branch: string): Promise<DuckDBConnection> {
  return (await cached(await dataDbPath(branch), initData)).conn;
}

export async function getControlConnection(): Promise<DuckDBConnection> {
  return (await cached(await controlDbPath())).conn;
}

const txConn = new AsyncLocalStorage<DuckDBConnection>();

export async function getConnection(): Promise<DuckDBConnection> {
  const tx = txConn.getStore();
  if (tx) return tx;
  return getDataConnection(await currentBranch());
}

export function inTransaction(): boolean {
  return txConn.getStore() !== undefined;
}

const txQueues = new Map<string, Promise<unknown>>();

export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (txConn.getStore()) return fn();

  const branch = await currentBranch();
  const file = await dataDbPath(branch);
  const run = async (): Promise<T> => {
    const h = await cached(file, initData);
    const c = await h.instance.connect();
    try {
      await c.run("begin transaction");
      let out: T;
      try {
        out = await txConn.run(c, fn);
      } catch (e) {
        await c.run("rollback").catch(() => {});
        throw e;
      }
      await c.run("commit");
      return out;
    } finally {
      c.closeSync();
    }
  };

  const prev = txQueues.get(file) ?? Promise.resolve();
  const next = prev.then(run, run);
  txQueues.set(
    file,
    next.then(
      () => {},
      () => {},
    ),
  );
  return next;
}

export async function forkBranchData(from: string, to: string): Promise<void> {
  const target = await dataDbPath(to);
  await dropBranchData(to);
  await copyDatabase(await getDataConnection(from), target);
}

export async function dropBranchData(branch: string): Promise<void> {
  if (branch === DEFAULT_BRANCH) return;
  const file = await dataDbPath(branch);
  const m = handles();
  const p = m.get(file);
  if (p) {
    m.delete(file);
    const h = await p;
    h.conn.closeSync();
    h.instance.closeSync();
  }
  await fs.rm(file, { force: true });
  await fs.rm(`${file}.wal`, { force: true });
}

export async function exportAllDatabases(destDir: string): Promise<string[]> {
  await fs.mkdir(destDir, { recursive: true });
  const dir = await dbDir();
  const files = (await fs.readdir(dir).catch(() => [])).filter(isDbFile);
  for (const f of files) {
    const h = await cached(
      path.join(dir, f),
      isControlDb(f) ? undefined : initData,
    );
    await copyDatabase(h.conn, path.join(destDir, f));
  }
  return files;
}

export async function closeAllConnections(): Promise<void> {
  const m = handles();
  const ps = [...m.values()];
  m.clear();
  for (const p of ps) {
    const h = await p.catch(() => null);
    if (!h) continue;
    h.conn.closeSync();
    h.instance.closeSync();
  }
}

function db(): Promise<DuckDBConnection> {
  return getConnection();
}

export async function reset(): Promise<void> {
  const c = await db();
  await c.run("delete from objects");
  await c.run("delete from links");
}

export async function upsertObject(
  type: string,
  id: string,
  attrs: Record<string, unknown>,
): Promise<void> {
  const c = await db();
  const p = await c.prepare(
    `insert into objects values ($1,$2,$3)
     on conflict (type, id) do update set attrs = excluded.attrs`,
  );
  p.bindVarchar(1, type);
  p.bindVarchar(2, id);
  p.bindVarchar(3, JSON.stringify(attrs));
  await p.run();
}

export async function deleteObjectsOfType(type: string): Promise<number> {
  const c = await db();
  const p = await c.prepare("select count(*) as n from objects where type = $1");
  p.bindVarchar(1, type);
  const n = Number(((await (await p.run()).getRowObjects())[0] as { n: unknown }).n ?? 0);
  for (const sql of [
    "delete from objects where type = $1",
    "delete from links where from_type = $1",
    "delete from links where to_type = $1",
  ]) {
    const d = await c.prepare(sql);
    d.bindVarchar(1, type);
    await d.run();
  }
  return n;
}

export async function deleteObjectsNotIn(type: string, keepIds: string[]): Promise<number> {
  const c = await db();
  const keep = new Set(keepIds);
  const p = await c.prepare("select id from objects where type = $1");
  p.bindVarchar(1, type);
  const rows = (await (await p.run()).getRowObjects()) as { id: string }[];
  const stale = rows.map((r) => String(r.id)).filter((id) => !keep.has(id));
  for (const id of stale) {
    const d = await c.prepare("delete from objects where type = $1 and id = $2");
    d.bindVarchar(1, type);
    d.bindVarchar(2, id);
    await d.run();
    const l = await c.prepare("delete from links where from_type = $1 and from_id = $2");
    l.bindVarchar(1, type);
    l.bindVarchar(2, id);
    await l.run();
  }
  return stale.length;
}

export async function deleteLinksFrom(
  from_type: string,
  from_id: string,
  name: string,
): Promise<void> {
  const c = await db();
  const p = await c.prepare(
    "delete from links where from_type = $1 and from_id = $2 and name = $3",
  );
  p.bindVarchar(1, from_type);
  p.bindVarchar(2, from_id);
  p.bindVarchar(3, name);
  await p.run();
}

export async function upsertObjects(
  type: string,
  items: { id: string; attrs: Record<string, unknown> }[],
): Promise<void> {
  if (items.length === 0) return;
  const c = await db();
  await c.run(`create or replace temp table _up_objects (type varchar, id varchar, attrs varchar)`);
  try {
    const ap = await c.createAppender("_up_objects");
    try {
      for (const it of items) {
        ap.appendVarchar(type);
        ap.appendVarchar(it.id);
        ap.appendVarchar(JSON.stringify(it.attrs));
        ap.endRow();
      }
      ap.flushSync();
    } finally {
      ap.closeSync();
    }
    await c.run(
      `delete from objects o where exists
         (select 1 from _up_objects u where u.type = o.type and u.id = o.id)`,
    );
    await c.run(`insert into objects select type, id, attrs from _up_objects`);
  } finally {
    await c.run(`drop table if exists _up_objects`);
  }
}

export async function deleteLinksFromMany(
  from_type: string,
  from_ids: string[],
  name: string,
): Promise<void> {
  if (from_ids.length === 0) return;
  const c = await db();
  await c.run(`create or replace temp table _del_links (id varchar)`);
  try {
    const ap = await c.createAppender("_del_links");
    try {
      for (const id of from_ids) {
        ap.appendVarchar(id);
        ap.endRow();
      }
      ap.flushSync();
    } finally {
      ap.closeSync();
    }
    const p = await c.prepare(
      `delete from links where from_type = $1 and name = $2
         and from_id in (select id from _del_links)`,
    );
    p.bindVarchar(1, from_type);
    p.bindVarchar(2, name);
    await p.run();
  } finally {
    await c.run(`drop table if exists _del_links`);
  }
}

export async function upsertLinks(links: StoredLink[]): Promise<void> {
  if (links.length === 0) return;
  const c = await db();
  const ap = await c.createAppender("links");
  try {
    for (const l of links) {
      ap.appendVarchar(l.from_type);
      ap.appendVarchar(l.from_id);
      ap.appendVarchar(l.name);
      ap.appendVarchar(l.to_type);
      ap.appendVarchar(l.to_id);
      ap.endRow();
    }
    ap.flushSync();
  } finally {
    ap.closeSync();
  }
}

export async function upsertLink(link: StoredLink): Promise<void> {
  const c = await db();
  const p = await c.prepare(
    `insert into links values ($1,$2,$3,$4,$5)`,
  );
  p.bindVarchar(1, link.from_type);
  p.bindVarchar(2, link.from_id);
  p.bindVarchar(3, link.name);
  p.bindVarchar(4, link.to_type);
  p.bindVarchar(5, link.to_id);
  await p.run();
}

function parseRows(rows: Record<string, unknown>[]): StoredObject[] {
  return rows.map((r) => ({
    id: String(r.id),
    attrs: JSON.parse(String(r.attrs)) as Record<string, unknown>,
  }));
}

export async function getObjects(type: string): Promise<StoredObject[]> {
  const c = await db();
  const p = await c.prepare(
    "select id, attrs from objects where type = $1 order by id",
  );
  p.bindVarchar(1, type);
  const r = await p.run();
  return parseRows((await r.getRowObjects()) as Record<string, unknown>[]);
}

export async function getObjectsPage(
  type: string,
  limit: number,
): Promise<StoredObject[]> {
  const c = await db();
  const p = await c.prepare(
    "select id, attrs from objects where type = $1 order by id limit $2",
  );
  p.bindVarchar(1, type);
  p.bindInteger(2, limit);
  const r = await p.run();
  return parseRows((await r.getRowObjects()) as Record<string, unknown>[]);
}

export async function countObjects(type: string): Promise<number> {
  const c = await db();
  const p = await c.prepare("select count(*) as n from objects where type = $1");
  p.bindVarchar(1, type);
  const rows = (await (await p.run()).getRowObjects()) as { n: unknown }[];
  return Number(rows[0]?.n ?? 0);
}

export async function getObject(
  type: string,
  id: string,
): Promise<StoredObject | null> {
  const c = await db();
  const p = await c.prepare(
    "select id, attrs from objects where type = $1 and id = $2",
  );
  p.bindVarchar(1, type);
  p.bindVarchar(2, id);
  const r = await p.run();
  const rows = parseRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return rows[0] ?? null;
}

export async function getLinksFrom(
  type: string,
  id: string,
): Promise<StoredLink[]> {
  const c = await db();
  const p = await c.prepare(
    "select * from links where from_type = $1 and from_id = $2",
  );
  p.bindVarchar(1, type);
  p.bindVarchar(2, id);
  const r = await p.run();
  return (await r.getRowObjects()) as unknown as StoredLink[];
}

export async function queryObjects(
  sql: string,
  params: string[],
): Promise<Record<string, unknown>[]> {
  const c = await db();
  const p = await c.prepare(sql);
  params.forEach((v, i) => p.bindVarchar(i + 1, v));
  const r = await p.run();
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map((row) => {
    const o: Record<string, unknown> = {};
    for (const k in row) o[k] = typeof row[k] === "bigint" ? Number(row[k]) : row[k];
    return o;
  });
}

export async function getLinksByName(
  from_type: string,
  name: string,
): Promise<StoredLink[]> {
  const c = await db();
  const p = await c.prepare(
    "select * from links where from_type = $1 and name = $2",
  );
  p.bindVarchar(1, from_type);
  p.bindVarchar(2, name);
  const r = await p.run();
  return (await r.getRowObjects()) as unknown as StoredLink[];
}

export async function getLinksTo(
  type: string,
  id: string,
): Promise<StoredLink[]> {
  const c = await db();
  const p = await c.prepare(
    "select * from links where to_type = $1 and to_id = $2",
  );
  p.bindVarchar(1, type);
  p.bindVarchar(2, id);
  const r = await p.run();
  return (await r.getRowObjects()) as unknown as StoredLink[];
}

export async function countByType(): Promise<Record<string, number>> {
  const c = await db();
  const r = await c.run(
    "select type, count(*)::int as n from objects group by type",
  );
  const rows = (await r.getRowObjects()) as { type: string; n: number }[];
  return Object.fromEntries(rows.map((x) => [x.type, Number(x.n)]));
}

export const SEARCH_LIMIT = 50;

export async function search(
  q: string,
): Promise<{ type: string; id: string; attrs: Record<string, unknown> }[]> {
  const c = await db();
  const p = await c.prepare(
    `select type, id, attrs from objects where attrs ilike $1 limit ${SEARCH_LIMIT}`,
  );
  p.bindVarchar(1, `%${q}%`);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows.map((row) => ({
    type: String(row.type),
    id: String(row.id),
    attrs: JSON.parse(String(row.attrs)) as Record<string, unknown>,
  }));
}
