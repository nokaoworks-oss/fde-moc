import { getConnection, withTransaction } from "@/lib/ontology/store";
import { conditionsToSql, kindLookup, type Condition, type SqlFragment } from "@/lib/ontology/filter";
import type { ListSource } from "@/lib/ontology/list-sql";
import { type AttributeType, type EditLockDef } from "@/lib/ontology/schema";
import { generateId } from "@/lib/utils";
import {
  repathMap,
  repathProblem,
  normalize as normalizeFolderPath,
  parentOf as parentFolderOf,
} from "@/lib/folders/path";
import { recordChanges } from "@/lib/datasets/history";
import { revisionOf } from "@/lib/datasets/revision";
import { loadEditLocks } from "@/lib/defs/loader";
import {
  changedLockedRows,
  lockConditions,
  lockFor,
  lockMessage,
  lockedRows,
} from "@/lib/datasets/locks";

export type DatasetColumn = { name: string; type: AttributeType };
export type DatasetMeta = {
  id: string;
  name: string;
  columns: DatasetColumn[];
  rowCount: number;
  createdAt: string;
  updatedAt: string;
  logicHash?: string;
  pipelineId?: string;
  keyColumn?: string;
  folder?: string;
};

const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

export class DuplicateKeyError extends Error {
  constructor(
    readonly keyColumn: string,
    readonly values: string[],
  ) {
    const shown = values.slice(0, 5).join(", ");
    super(`主キー「${keyColumn}」の値が重複しています: ${shown}${values.length > 5 ? " ほか" : ""}`);
    this.name = "DuplicateKeyError";
  }
}

export class EditLockedError extends Error {
  constructor(
    readonly lock: EditLockDef,
    readonly rows: Record<string, unknown>[],
  ) {
    super(`${lockMessage(lock)}（対象 ${rows.length} 件）`);
    this.name = "EditLockedError";
  }
}

export class StaleWriteError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super(
      "この内容は、あなたが開いたあとに別の操作で変更されています。" +
        "上書きすると先の変更が消えるため、いったん読み直してから訂正してください。",
    );
    this.name = "StaleWriteError";
  }
}

function assertFresh(
  baseRevision: string | undefined,
  rows: Record<string, unknown>[],
  columns: string[],
): void {
  if (baseRevision === undefined) return;
  const now = revisionOf(rows, columns);
  if (now !== baseRevision) throw new StaleWriteError(baseRevision, now);
}

async function assertNotLocked(id: string, touched: Record<string, unknown>[]): Promise<void> {
  if (touched.length === 0) return;
  const lock = lockFor({ editLocks: await loadEditLocks() }, id);
  if (!lock) return;
  const hit = lockedRows(lock, touched);
  if (hit.length) throw new EditLockedError(lock, hit);
}

async function currentLockedRows(
  id: string,
  lock: EditLockDef,
): Promise<Record<string, unknown>[]> {
  const { sql, params } = conditionsToSql(lockConditions(lock), qid);
  const c = await ensure();
  const p = await c.prepare(`select * from ${qid(tableOf(id))} where ${sql}`);
  params.forEach((v, i) => p.bindVarchar(i + 1, v));
  const r = await p.run();
  return jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
}

async function assertLockedPartUnchanged(
  meta: DatasetMeta,
  after: Record<string, unknown>[],
  affects: (row: Record<string, unknown>) => boolean = () => true,
): Promise<void> {
  const lock = lockFor({ editLocks: await loadEditLocks() }, meta.id);
  if (!lock) return;
  const before = (await currentLockedRows(meta.id, lock)).filter(affects);
  const columns = meta.columns.map((c) => c.name);
  const changed = changedLockedRows(lock, before, after, columns);
  if (changed.length) throw new EditLockedError(lock, changed);
}

function internalDuplicates(
  rows: Record<string, unknown>[],
  keyColumn: string,
): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const r of rows) {
    const v = String(r[keyColumn] ?? "").trim();
    if (v === "") continue;
    if (seen.has(v)) dup.add(v);
    else seen.add(v);
  }
  return [...dup];
}

export function jsonSafeRows(
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const k in r) o[k] = typeof r[k] === "bigint" ? Number(r[k]) : r[k];
    return o;
  });
}

async function ensure() {
  const c = await getConnection();
  await c.run(
    `create table if not exists datasets (
       id varchar primary key, name varchar, columns varchar,
       row_count integer, created_at varchar, pipeline_id varchar,
       key_column varchar
     )`,
  );
  const have = new Set(await physicalColumns(c, "datasets"));
  for (const col of ["pipeline_id", "key_column", "folder", "updated_at", "logic_hash"])
    if (!have.has(col)) await c.run(`alter table datasets add column ${qid(col)} varchar`);
  if (have.has("view_id")) await c.run(`alter table datasets drop column "view_id"`);
  await c.run(`create table if not exists dataset_folders (path varchar primary key)`);
  return c;
}

function normFolder(path: string): string {
  return path
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .join("/");
}

function ancestorPaths(path: string): string[] {
  const segs = normFolder(path).split("/").filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const s of segs) {
    cur = cur ? `${cur}/${s}` : s;
    out.push(cur);
  }
  return out;
}

function newId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return generateId((base || "ds") + "_");
}

const tableOf = (id: string) => `ds_${id}`;

type Conn = Awaited<ReturnType<typeof getConnection>>;

async function insertMeta(c: Conn, meta: DatasetMeta): Promise<void> {
  const pm = await c.prepare(
    `insert into datasets (id, name, columns, row_count, created_at, pipeline_id, key_column, folder, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  );
  pm.bindVarchar(1, meta.id);
  pm.bindVarchar(2, meta.name);
  pm.bindVarchar(3, JSON.stringify(meta.columns));
  pm.bindInteger(4, meta.rowCount);
  pm.bindVarchar(5, meta.createdAt);
  if (meta.pipelineId === undefined) pm.bindNull(6);
  else pm.bindVarchar(6, meta.pipelineId);
  if (meta.keyColumn === undefined) pm.bindNull(7);
  else pm.bindVarchar(7, meta.keyColumn);
  if (meta.folder === undefined) pm.bindNull(8);
  else pm.bindVarchar(8, meta.folder);
  pm.bindVarchar(9, meta.updatedAt);
  await pm.run();
}

async function assertUniqueSql(c: Conn, sql: string, keyColumn: string): Promise<void> {
  const r = await c.run(
    `select ${qid(keyColumn)} as k from (${sql}) t
     group by ${qid(keyColumn)} having count(*) > 1 limit 5`,
  );
  const rows = (await r.getRowObjects()) as { k: unknown }[];
  if (rows.length)
    throw new DuplicateKeyError(keyColumn, rows.map((x) => String(x.k ?? "")));
}

const lit = (s: string) => `'${String(s).replace(/'/g, "''")}'`;

async function physicalColumns(c: Conn, table: string): Promise<string[]> {
  const r = await c.run(`select name from pragma_table_info(${lit(table)})`);
  return ((await r.getRowObjects()) as { name: unknown }[]).map((x) => String(x.name));
}

async function appendAll(
  c: Conn,
  table: string,
  rows: Record<string, unknown>[],
): Promise<void> {
  if (rows.length === 0) return;
  const names = await physicalColumns(c, table);
  if (names.length === 0) return;
  const ap = await c.createAppender(table);
  try {
    for (const row of rows) {
      for (const n of names) {
        const v = row[n];
        ap.appendVarchar(v === undefined || v === null ? "" : String(v));
      }
      ap.endRow();
    }
    ap.flushSync();
  } finally {
    ap.closeSync();
  }
}

async function writeTable(
  c: Conn,
  id: string,
  columns: DatasetColumn[],
  rows: Record<string, unknown>[],
): Promise<void> {
  const tbl = tableOf(id);
  const names = columns.map((col) => col.name);
  await c.run(`drop table if exists ${qid(tbl)}`);
  await c.run(`create table ${qid(tbl)} (${names.map((n) => `${qid(n)} varchar`).join(", ")})`);
  await appendAll(c, tbl, rows);
}

export async function registerDataset(input: {
  name: string;
  columns: DatasetColumn[];
  rows: Record<string, unknown>[];
}): Promise<DatasetMeta> {
  const key = input.columns[0]?.name;
  if (key) {
    const dup = internalDuplicates(input.rows, key);
    if (dup.length) throw new DuplicateKeyError(key, dup);
  }
  const id = newId(input.name);
  const now = new Date().toISOString();
  const meta: DatasetMeta = {
    id,
    name: input.name,
    columns: input.columns,
    rowCount: input.rows.length,
    createdAt: now,
    updatedAt: now,
    keyColumn: key,
  };
  return withTransaction(async () => {
    const c = await ensure();
    await writeTable(c, id, input.columns, input.rows);
    await insertMeta(c, meta);
    await recordChanges(id, meta.name, [
      { key: "(全行)", op: "insert", after: { rowCount: input.rows.length } },
    ]);
    return meta;
  });
}

export async function createDatasetFromQuery(input: {
  name: string;
  columns: DatasetColumn[];
  sql: string;
  pipelineId?: string;
}): Promise<DatasetMeta> {
  const c = await ensure();
  if (input.columns[0]) await assertUniqueSql(c, input.sql, input.columns[0].name);
  const id = newId(input.name);
  const tbl = tableOf(id);
  await c.run(`create table ${qid(tbl)} as ${input.sql}`);
  const rowCount = await countRows(c, id);
  const now = new Date().toISOString();
  const meta: DatasetMeta = {
    id,
    name: input.name,
    columns: input.columns,
    rowCount,
    createdAt: now,
    updatedAt: now,
    pipelineId: input.pipelineId,
    keyColumn: input.columns[0]?.name,
  };
  await insertMeta(c, meta);
  return meta;
}

async function countRows(c: Conn, id: string): Promise<number> {
  const r = await c.run(`select count(*)::int as n from ${qid(tableOf(id))}`);
  return Number((((await r.getRowObjects())[0] ?? { n: 0 }) as { n: number }).n);
}

async function setRowCount(c: Conn, id: string): Promise<number> {
  const rowCount = await countRows(c, id);
  const p = await c.prepare(`update datasets set row_count=$1, updated_at=$2 where id=$3`);
  p.bindInteger(1, rowCount);
  p.bindVarchar(2, new Date().toISOString());
  p.bindVarchar(3, id);
  await p.run();
  return rowCount;
}

function parseMeta(row: Record<string, unknown>): DatasetMeta {
  const columns = JSON.parse(String(row.columns)) as DatasetColumn[];
  return {
    id: String(row.id),
    name: String(row.name),
    columns,
    rowCount: Number(row.row_count),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
    logicHash: row.logic_hash == null ? undefined : String(row.logic_hash),
    pipelineId: row.pipeline_id == null ? undefined : String(row.pipeline_id),
    keyColumn: row.key_column == null ? columns[0]?.name : String(row.key_column),
    folder: row.folder == null ? "" : String(row.folder),
  };
}

export async function listDatasets(): Promise<DatasetMeta[]> {
  const c = await ensure();
  const r = await c.run("select * from datasets order by created_at desc");
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows.map(parseMeta);
}

async function getMeta(id: string): Promise<DatasetMeta | null> {
  const c = await ensure();
  const p = await c.prepare("select * from datasets where id = $1");
  p.bindVarchar(1, id);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows[0] ? parseMeta(rows[0]) : null;
}

export async function getDatasetMeta(id: string): Promise<DatasetMeta | null> {
  return getMeta(id);
}

export async function getDataset(
  id: string,
  limit: number,
): Promise<{ meta: DatasetMeta; rows: Record<string, unknown>[] } | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  const c = await ensure();
  const r = await c.run(
    `select rowid as __rowid, * from ${qid(tableOf(id))} limit ${Number(limit)}`,
  );
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return { meta, rows };
}

export async function datasetSource(id: string): Promise<{
  meta: DatasetMeta;
  src: ListSource;
  run: (f: SqlFragment) => Promise<Record<string, unknown>[]>;
} | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  const c = await ensure();
  const src: ListSource = {
    from: qid(tableOf(id)),
    base: { sql: "true", params: [] },
    col: qid,
    columns: meta.columns.map((col) => ({ name: col.name, label: col.name, type: col.type })),
    select: "rowid as __rowid, *",
    tieBreak: "rowid",
  };
  const run = async (f: SqlFragment) => {
    const p = await c.prepare(f.sql);
    f.params.forEach((v, i) => p.bindVarchar(i + 1, v));
    const r = await p.run();
    return jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  };
  return { meta, src, run };
}

export async function distinctOptions(
  id: string,
  valueColumn: string,
  labelColumn: string,
  where: readonly Condition[] = [],
): Promise<{ value: string; label: string }[]> {
  const meta = await getMeta(id);
  if (!meta) throw new Error(`データセット ${id} がありません`);
  const known = new Set(meta.columns.map((col) => col.name));
  const referenced = [
    valueColumn,
    labelColumn,
    ...where.flatMap((c) => [c.attribute, ...(c.valueAttribute ? [c.valueAttribute] : [])]),
  ];
  const missing = [...new Set(referenced)].filter((n) => !known.has(n));
  if (missing.length)
    throw new Error(`「${meta.name}」に列がありません: ${missing.join("、")}`);

  const { sql: cond, params } = conditionsToSql(where, qid, 0, "all", kindLookup(meta.columns));
  const val = qid(valueColumn);
  const c = await ensure();
  const p = await c.prepare(
    `select ${val} as v, min(${qid(labelColumn)}) as l, min(rowid) as ord ` +
      `from ${qid(tableOf(id))} ` +
      `where (${cond}) and trim(coalesce(${val}, '')) <> '' ` +
      `group by v order by ord`,
  );
  params.forEach((v, i) => p.bindVarchar(i + 1, v));
  const r = await p.run();
  return ((await r.getRowObjects()) as { v: unknown; l: unknown }[]).map((row) => ({
    value: String(row.v ?? ""),
    label: String(row.l ?? ""),
  }));
}

export async function maxNumberSuffix(
  id: string,
  column: string,
  prefix: string,
): Promise<{ max: number; width: number } | null> {
  const meta = await getMeta(id);
  if (!meta || !meta.columns.some((col) => col.name === column)) return null;
  const c = await ensure();
  const q = `coalesce(${qid(column)}, '')`;
  const rest = `substr(${q}, ${prefix.length + 1})`;
  const p = await c.prepare(
    `select max(try_cast(${rest} as bigint)) as mx, max(length(${rest})) as w ` +
      `from ${qid(tableOf(id))} ` +
      `where starts_with(${q}, $1) and regexp_matches(${rest}, '^[0-9]+$')`,
  );
  p.bindVarchar(1, prefix);
  const r = await p.run();
  const row = ((await r.getRowObjects()) as { mx: unknown; w: unknown }[])[0];
  return { max: Number(row?.mx ?? 0), width: Number(row?.w ?? 0) };
}

export async function rebuildDataset(
  id: string,
  input: { columns: DatasetColumn[]; sql: string; logicHash?: string },
): Promise<number> {
  const c = await ensure();
  if (input.columns[0]) await assertUniqueSql(c, input.sql, input.columns[0].name);
  const tbl = tableOf(id);
  await c.run(`drop table if exists ${qid(tbl)}`);
  await c.run(`create table ${qid(tbl)} as ${input.sql}`);
  const rowCount = await countRows(c, id);
  const p = await c.prepare(
    `update datasets set columns=$1, row_count=$2, updated_at=$3, logic_hash=$4 where id=$5`,
  );
  p.bindVarchar(1, JSON.stringify(input.columns));
  p.bindInteger(2, rowCount);
  p.bindVarchar(3, new Date().toISOString());
  if (input.logicHash === undefined) p.bindNull(4);
  else p.bindVarchar(4, input.logicHash);
  p.bindVarchar(5, id);
  await p.run();
  return rowCount;
}

export async function renameDataset(id: string, name: string): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta || !name.trim()) return false;
  const c = await ensure();
  const p = await c.prepare(`update datasets set name=$1 where id=$2`);
  p.bindVarchar(1, name.trim());
  p.bindVarchar(2, id);
  await p.run();
  return true;
}

export async function addDatasetColumns(
  id: string,
  columns: DatasetColumn[],
): Promise<{ added: string[] }> {
  return withTransaction(async () => {
    const c = await ensure();
    const meta = await getMeta(id);
    if (!meta) throw new Error(`データセット ${id} がありません`);
    if (meta.pipelineId !== undefined)
      throw new Error(`「${meta.name}」は計算で作られたデータセットなので、列は足せません`);

    const have = new Set(meta.columns.map((x) => x.name));
    const add = columns.filter((x) => !have.has(x.name));
    if (add.length === 0) return { added: [] };

    const tbl = tableOf(id);
    for (const col of add)
      await c.run(`alter table ${qid(tbl)} add column ${qid(col.name)} varchar`);

    const p = await c.prepare(`update datasets set columns=$1 where id=$2`);
    p.bindVarchar(1, JSON.stringify([...meta.columns, ...add]));
    p.bindVarchar(2, id);
    await p.run();
    return { added: add.map((x) => x.name) };
  });
}

export async function setFolder(id: string, folder: string): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta) return false;
  const norm = normFolder(folder);
  if (norm) await createFolder(norm);
  const c = await ensure();
  const p = await c.prepare(`update datasets set folder=$1 where id=$2`);
  p.bindVarchar(1, norm);
  p.bindVarchar(2, id);
  await p.run();
  return true;
}

export async function listFolders(): Promise<string[]> {
  const c = await ensure();
  const r = await c.run(`select path from dataset_folders order by path`);
  return ((await r.getRowObjects()) as { path: unknown }[]).map((x) => String(x.path));
}

export async function createFolder(path: string): Promise<void> {
  const norm = normFolder(path);
  if (!norm) return;
  const c = await ensure();
  for (const p of ancestorPaths(norm)) {
    const st = await c.prepare(
      `insert into dataset_folders values ($1) on conflict (path) do nothing`,
    );
    st.bindVarchar(1, p);
    await st.run();
  }
}

export async function repathFolder(
  from: string,
  to: string,
): Promise<{ ok: boolean; reason?: string }> {
  const folders = await listFolders();
  const problem = repathProblem(from, to, folders);
  if (problem) return { ok: false, reason: problem };
  const map = repathMap(folders, from, to);
  if (map.size === 0) return { ok: true };

  return withTransaction(async () => {
    const c = await ensure();
    await createFolder(normalizeFolderPath(to));
    for (const [before, after] of map) {
      const up = await c.prepare(
        `insert into dataset_folders values ($1) on conflict (path) do nothing`,
      );
      up.bindVarchar(1, after);
      await up.run();
      const mv = await c.prepare(`update datasets set folder=$1 where folder=$2`);
      mv.bindVarchar(1, after);
      mv.bindVarchar(2, before);
      await mv.run();
      const rm = await c.prepare(`delete from dataset_folders where path=$1`);
      rm.bindVarchar(1, before);
      await rm.run();
    }
    return { ok: true };
  });
}

export async function folderContents(
  path: string,
): Promise<{ datasets: number; folders: number }> {
  const norm = normFolder(path);
  const inside = (f: string | undefined) =>
    f === norm || (f ?? "").startsWith(norm + "/");
  return {
    datasets: (await listDatasets()).filter((d) => inside(d.folder)).length,
    folders: (await listFolders()).filter((p) => p !== norm && p.startsWith(norm + "/"))
      .length,
  };
}

export async function deleteFolder(
  path: string,
  withContents = false,
): Promise<{ ok: boolean; reason?: string; moved?: number }> {
  const norm = normFolder(path);
  if (!norm) return { ok: false, reason: "パスが不正です" };
  const has = await folderContents(norm);
  if ((has.datasets > 0 || has.folders > 0) && !withContents)
    return { ok: false, reason: "空でないフォルダは削除できません" };

  const parent = parentFolderOf(norm);
  return withTransaction(async () => {
    const c = await ensure();
    const mv = await c.prepare(
      `update datasets set folder=$1 where folder=$2 or starts_with(coalesce(folder,''), $3)`,
    );
    mv.bindVarchar(1, parent);
    mv.bindVarchar(2, norm);
    mv.bindVarchar(3, norm + "/");
    await mv.run();
    const rm = await c.prepare(
      `delete from dataset_folders where path=$1 or starts_with(path, $2)`,
    );
    rm.bindVarchar(1, norm);
    rm.bindVarchar(2, norm + "/");
    await rm.run();
    return { ok: true, moved: has.datasets };
  });
}

async function readRow(id: string, rowid: number): Promise<Record<string, unknown> | null> {
  const c = await ensure();
  const r = await c.run(
    `select * from ${qid(tableOf(id))} where rowid = ${Number(rowid)} limit 1`,
  );
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return rows[0] ?? null;
}

async function readRowsByKey(
  id: string,
  column: string,
  value: string,
): Promise<Record<string, unknown>[]> {
  const c = await ensure();
  const p = await c.prepare(
    `select rowid as __rowid, * from ${qid(tableOf(id))} where trim(${qid(column)}) = $1`,
  );
  p.bindVarchar(1, value);
  const r = await p.run();
  return jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
}

export async function findRowByKey(
  id: string,
  column: string,
  value: string,
): Promise<Record<string, unknown> | null> {
  const meta = await getMeta(id);
  if (!meta || !meta.columns.some((c) => c.name === column)) return null;
  return (await readRowsByKey(id, column, value.trim()))[0] ?? null;
}

export async function keyValues(id: string, column: string): Promise<Set<string>> {
  const c = await ensure();
  const r = await c.run(`select distinct ${qid(column)} as k from ${qid(tableOf(id))}`);
  const rows = (await r.getRowObjects()) as { k: unknown }[];
  return new Set(rows.map((x) => String(x.k ?? "").trim()));
}

export async function deleteRowsByKey(
  id: string,
  column: string,
  keys: string[],
): Promise<number> {
  const meta = await getMeta(id);
  if (!meta || keys.length === 0) return 0;
  if (!meta.columns.some((c) => c.name === column)) return 0;
  return withTransaction(async () => {
    const c = await ensure();
    const removed: { key: string; op: "delete"; before: Record<string, unknown> }[] = [];
    for (const k of keys)
      for (const row of await readRowsByKey(id, column, k))
        removed.push({ key: k, op: "delete", before: row });
    await assertNotLocked(id, removed.map((r) => r.before));
    const p = await c.prepare(
      `delete from ${qid(tableOf(id))} where trim(${qid(column)}) = $1`,
    );
    for (const k of keys) {
      p.bindVarchar(1, k);
      await p.run();
    }
    await recordChanges(id, meta.name, removed);
    await setRowCount(c, id);
    return keys.length;
  });
}

export async function appendRows(
  id: string,
  rows: Record<string, unknown>[],
): Promise<DatasetMeta | null> {
  const meta = await getMeta(id);
  if (!meta || rows.length === 0) return meta;
  return withTransaction(async () => {
    await assertNotLocked(id, rows);
    const c = await ensure();
    const key = meta.keyColumn ?? meta.columns[0]?.name;
    if (key) {
      const dupIn = internalDuplicates(rows, key);
      if (dupIn.length) throw new DuplicateKeyError(key, dupIn);
      const existing = await keyValues(id, key);
      const clash = [
        ...new Set(
          rows.map((r) => String(r[key] ?? "").trim()).filter((v) => v && existing.has(v)),
        ),
      ];
      if (clash.length) throw new DuplicateKeyError(key, clash);
    }
    await appendAll(c, tableOf(id), rows);
    await recordChanges(
      id,
      meta.name,
      rows.map((r) => ({
        key: key ? String(r[key] ?? "").trim() : "",
        op: "insert" as const,
        after: r,
      })),
    );
    return { ...meta, rowCount: await setRowCount(c, id) };
  });
}

export async function deleteRow(
  id: string,
  rowid: number,
  baseRevision?: string,
): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta) return false;
  return withTransaction(async () => {
    const c = await ensure();
    const before = await readRow(id, rowid);
    assertFresh(baseRevision, before ? [before] : [], meta.columns.map((x) => x.name));
    await assertNotLocked(id, before ? [before] : []);
    const keyCol = meta.keyColumn ?? meta.columns[0]?.name;
    await c.run(`delete from ${qid(tableOf(id))} where rowid = ${Number(rowid)}`);
    await recordChanges(id, meta.name, [
      {
        key: keyCol && before ? String(before[keyCol] ?? "").trim() : String(rowid),
        op: "delete",
        before,
      },
    ]);
    await setRowCount(c, id);
    return true;
  });
}

export async function updateRow(
  id: string,
  rowid: number,
  values: Record<string, unknown>,
  baseRevision?: string,
): Promise<{ ok: boolean; error?: string }> {
  const meta = await getMeta(id);
  if (!meta) return { ok: false, error: "データセットが見つかりません" };
  return withTransaction(async () => {
    const before = await readRow(id, rowid);
    if (!before) return { ok: false, error: "対象の行がありません" };

    const key = meta.keyColumn ?? meta.columns[0]?.name;
    const names = meta.columns.map((c) => c.name);
    assertFresh(baseRevision, [before], names);
    const after: Record<string, unknown> = {};
    for (const n of names) after[n] = n in values ? values[n] : before[n];

    if (key && String(after[key] ?? "").trim() !== String(before[key] ?? "").trim())
      return { ok: false, error: `主キー「${key}」は変更できません` };

    await assertNotLocked(id, [before, after]);

    const c = await ensure();
    const sets = names.map((n, i) => `${qid(n)} = $${i + 1}`).join(", ");
    const p = await c.prepare(
      `update ${qid(tableOf(id))} set ${sets} where rowid = ${Number(rowid)}`,
    );
    names.forEach((n, i) => {
      const v = after[n];
      p.bindVarchar(i + 1, v === undefined || v === null ? "" : String(v));
    });
    await p.run();
    await recordChanges(id, meta.name, [
      { key: key ? String(after[key] ?? "").trim() : String(rowid), op: "update", before, after },
    ]);
    return { ok: true };
  });
}

export async function replaceGroup(
  id: string,
  column: string,
  value: string,
  rows: Record<string, unknown>[],
  baseRevision?: string,
): Promise<{ ok: boolean; error?: string; removed: number; added: number }> {
  const meta = await getMeta(id);
  if (!meta) return { ok: false, error: "データセットが見つかりません", removed: 0, added: 0 };
  if (!meta.columns.some((c) => c.name === column))
    return { ok: false, error: `列「${column}」がありません`, removed: 0, added: 0 };

  const key = meta.keyColumn ?? meta.columns[0]?.name;
  if (key) {
    const dup = internalDuplicates(rows, key);
    if (dup.length) throw new DuplicateKeyError(key, dup);
  }

  return withTransaction(async () => {
    const before = await readRowsByKey(id, column, value);
    assertFresh(baseRevision, before, meta.columns.map((x) => x.name));
    await assertNotLocked(id, [...before, ...rows]);
    const c = await ensure();
    const del = await c.prepare(
      `delete from ${qid(tableOf(id))} where trim(${qid(column)}) = $1`,
    );
    del.bindVarchar(1, value);
    await del.run();

    await appendAll(c, tableOf(id), rows);

    await recordChanges(id, meta.name, [
      ...before.map((b) => ({
        key: key ? String(b[key] ?? "").trim() : value,
        op: "delete" as const,
        before: b,
      })),
      ...rows.map((r) => ({
        key: key ? String(r[key] ?? "").trim() : value,
        op: "insert" as const,
        after: r,
      })),
    ]);

    await setRowCount(c, id);
    return { ok: true, removed: before.length, added: rows.length };
  });
}

export async function replaceImportedRows(
  id: string,
  rows: Record<string, unknown>[],
): Promise<DatasetMeta | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  const key = meta.keyColumn ?? meta.columns[0]?.name;
  if (key) {
    const dup = internalDuplicates(rows, key);
    if (dup.length) throw new DuplicateKeyError(key, dup);
  }
  return withTransaction(async () => {
    const c = await ensure();
    await assertLockedPartUnchanged(meta, rows);
    await writeTable(c, id, meta.columns, rows);
    await recordChanges(id, meta.name, [
      {
        key: "(全行)",
        op: "update",
        before: { rowCount: meta.rowCount },
        after: { rowCount: rows.length },
      },
    ]);
    return { ...meta, rowCount: await setRowCount(c, id) };
  });
}

export async function upsertRows(
  id: string,
  rows: Record<string, unknown>[],
): Promise<{ inserted: number; updated: number } | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  const key = meta.keyColumn ?? meta.columns[0]?.name;
  if (!key) return null;
  const names = meta.columns.map((col) => col.name);
  const tbl = tableOf(id);

  const dup = internalDuplicates(rows, key);
  if (dup.length) throw new DuplicateKeyError(key, dup);

  return withTransaction(async () => {
    const c = await ensure();
    const incoming = new Set(rows.map((r) => String(r[key] ?? "").trim()));
    await assertLockedPartUnchanged(meta, rows, (r) =>
      incoming.has(String(r[key] ?? "").trim()),
    );

    const staging = `_upsert_${id}`;
    await c.run(`drop table if exists ${qid(staging)}`);
    await c.run(
      `create temp table ${qid(staging)} (${names.map((n) => `${qid(n)} varchar`).join(", ")})`,
    );
    let inserted = 0;
    let updated = 0;
    let overwritten: Record<string, unknown>[] = [];
    try {
      await appendAll(c, staging, rows);

      const cnt = await c.run(
        `select
           count(*) filter (where t.${qid(key)} is not null) as upd,
           count(*) filter (where t.${qid(key)} is null) as ins
         from ${qid(staging)} s
         left join ${qid(tbl)} t on trim(coalesce(t.${qid(key)}, '')) = trim(coalesce(s.${qid(key)}, ''))`,
      );
      const c0 = (await cnt.getRowObjects())[0] as { upd: unknown; ins: unknown };
      updated = Number(c0?.upd ?? 0);
      inserted = Number(c0?.ins ?? 0);

      if (updated > 0 && updated <= HISTORY_DETAIL_LIMIT) {
        const r = await c.run(
          `select t.* from ${qid(tbl)} t where trim(coalesce(t.${qid(key)}, '')) in
             (select trim(coalesce(${qid(key)}, '')) from ${qid(staging)})`,
        );
        overwritten = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
      }

      await c.run(
        `delete from ${qid(tbl)} where trim(coalesce(${qid(key)}, '')) in
           (select trim(coalesce(${qid(key)}, '')) from ${qid(staging)})`,
      );
      await c.run(
        `insert into ${qid(tbl)} (${names.map(qid).join(", ")})
         select ${names.map(qid).join(", ")} from ${qid(staging)}`,
      );
    } finally {
      await c.run(`drop table if exists ${qid(staging)}`);
    }

    await recordMerge(id, meta.name, key, rows, overwritten, inserted, updated);
    await setRowCount(c, id);
    return { inserted, updated };
  });
}

const HISTORY_DETAIL_LIMIT = 500;

async function recordMerge(
  id: string,
  name: string,
  key: string,
  rows: Record<string, unknown>[],
  overwritten: Record<string, unknown>[],
  inserted: number,
  updated: number,
): Promise<void> {
  const k = (r: Record<string, unknown>) => String(r[key] ?? "").trim();
  if (rows.length > HISTORY_DETAIL_LIMIT) {
    await recordChanges(id, name, [
      {
        key: "(差分マージ)",
        op: "update",
        before: { 上書き: updated, 追加: inserted },
        after: { 受け取った行: rows.length },
      },
    ]);
    return;
  }
  const before = new Map(overwritten.map((r) => [k(r), r]));
  await recordChanges(
    id,
    name,
    rows.map((r) => {
      const b = before.get(k(r));
      return b
        ? { key: k(r), op: "update" as const, before: b, after: r }
        : { key: k(r), op: "insert" as const, after: r };
    }),
  );
}

export async function deleteDataset(id: string): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta) return false;
  const lock = lockFor({ editLocks: await loadEditLocks() }, id);
  if (lock) await assertNotLocked(id, await currentLockedRows(id, lock));
  return withTransaction(async () => {
    const c = await ensure();
    await recordChanges(id, meta.name, [
      {
        key: "(データセット)",
        op: "delete",
        before: { name: meta.name, rowCount: meta.rowCount, columns: meta.columns.length },
      },
    ]);
    await c.run(`drop table if exists ${qid(tableOf(id))}`);
    const p = await c.prepare("delete from datasets where id = $1");
    p.bindVarchar(1, id);
    await p.run();
    return true;
  });
}
