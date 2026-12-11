import { getConnection, withTransaction } from "@/lib/ontology/store";
import { conditionsToSql, kindLookup, type Condition } from "@/lib/ontology/filter";
import { viewDef, type AttributeType, type EditLockDef, type ViewDef } from "@/lib/ontology/schema";
import { generateId } from "@/lib/utils";
import {
  repathMap,
  repathProblem,
  normalize as normalizeFolderPath,
  parentOf as parentFolderOf,
} from "@/lib/folders/path";
import { recordChanges } from "@/lib/datasets/history";
import { revisionOf } from "@/lib/datasets/revision";
import { loadEditLocks, readDefs } from "@/lib/defs/loader";
import { viewSql } from "@/lib/views/sql";
import {
  changedLockedRows,
  lockConditions,
  lockFor,
  lockMessage,
  lockedRows,
} from "@/lib/datasets/locks";

/**
 * データセット・ストア（DuckDB, server専用）。
 * 取込データを「スキーマ確定→登録」した結果を永続化する。
 * 各データセットは物理テーブル ds_<id>（列は堅牢性優先で VARCHAR 保持）として作られ、
 * 確定した型は datasets メタに記録する。加工・結合(JOIN)・ユニオン・集計はこの実テーブル
 * に対する SQL として実現する（＝土台）。派生データセットは生成元の変換スペック(spec)を
 * メタに保持し、再計算（元データ更新→再実行）できる。
 */

export type DatasetColumn = { name: string; type: AttributeType };
export type DatasetMeta = {
  id: string;
  name: string;
  columns: DatasetColumn[];
  rowCount: number;
  createdAt: string;
  /** 中身が最後に変わった時刻。リネージの「最新性」はこれを上流と比べて判定する。 */
  updatedAt: string;
  /** 作り直したときの定義の指紋。いまの定義と食い違えば「ロジックが古い」。取込元は無し。 */
  logicHash?: string;
  /** 派生データセットの生成元パイプラインID（defs/pipelines/<id>.json が唯一の真実）。取込元は無し。 */
  pipelineId?: string;
  /** 主キー列（行追加・変換の重複チェックに使う）。登録時に先頭列で確定＝以後不変。 */
  keyColumn?: string;
  /** 整理用フォルダのパス（"/" 区切り。空＝ルート）。データ本体には影響しない。 */
  folder?: string;
  /**
   * ビューの定義 id（defs/views/<id>.json が唯一の真実）。入っていれば **行を持たない**。
   * 実体は DuckDB の VIEW なので、読むたびに元データセットから合成される。
   */
  viewId?: string;
};

/** SQL 識別子を安全に引用（"→"" でエスケープ）。 */
const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * 主キー重複エラー。取込・変換・手入力すべての書き込み経路で一貫して投げる。
 * ルート側はこれを捕捉して 409 等で返す（呼び出し側で instanceof 判定可）。
 */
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

/**
 * 締め（編集ロック）に阻まれた書き込み。
 * ルート側はこれを捕捉して 409 で返す（lib/api/with-validation.ts）。
 */
export class EditLockedError extends Error {
  constructor(
    readonly lock: EditLockDef,
    readonly rows: Record<string, unknown>[],
  ) {
    super(`${lockMessage(lock)}（対象 ${rows.length} 件）`);
    this.name = "EditLockedError";
  }
}

/**
 * 読んだあとに別の人が先に書き換えていた（後勝ちの防止）。
 * ルート側はこれを捕捉して 409 で返す（lib/api/with-validation.ts）。
 */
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

/** 読んだときの印と今の姿が違えば止める。印が無ければ何もしない（既存経路は素通り）。 */
function assertFresh(
  baseRevision: string | undefined,
  rows: Record<string, unknown>[],
  columns: string[],
): void {
  if (baseRevision === undefined) return;
  const now = revisionOf(rows, columns);
  if (now !== baseRevision) throw new StaleWriteError(baseRevision, now);
}

/**
 * 締めに触れる書き込みなら投げる。**書き込み関数は必ずこれを通すこと。**
 *
 * 判定をルート側に置くと、書き込み経路が増えたときに付け忘れる。
 * 実際、行単位の API だけが締めを見ていて、取り込み直し・データセット削除・
 * API 連携取込は素通りしていた。だからここ（＝唯一書き込む場所）に置く。
 */
async function assertNotLocked(id: string, touched: Record<string, unknown>[]): Promise<void> {
  if (touched.length === 0) return;
  const lock = lockFor({ editLocks: await loadEditLocks() }, id);
  if (!lock) return;
  const hit = lockedRows(lock, touched);
  if (hit.length) throw new EditLockedError(lock, hit);
}

/**
 * いま締めの中にある行。締めの範囲だけを SQL で取るので、全行は読まない。
 * 判定条件は lockConditions が唯一の定義（JS と同じ意味で評価される）。
 */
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

/**
 * 大量に書き換える操作（取り込み直し・差分マージ）の締め判定。
 * 締めの中の内容が前後で変わらないなら通す ―― 変わらないものは触れていない。
 */
async function assertLockedPartUnchanged(
  meta: DatasetMeta,
  after: Record<string, unknown>[],
  /** 影響を受ける既存行を絞る（差分マージは主キーが一致する行だけ触る）。 */
  affects: (row: Record<string, unknown>) => boolean = () => true,
): Promise<void> {
  const lock = lockFor({ editLocks: await loadEditLocks() }, meta.id);
  if (!lock) return;
  const before = (await currentLockedRows(meta.id, lock)).filter(affects);
  const columns = meta.columns.map((c) => c.name);
  const changed = changedLockedRows(lock, before, after, columns);
  if (changed.length) throw new EditLockedError(lock, changed);
}

/** rows 内で keyColumn の値が重複するもの（空値は無視）。 */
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

/**
 * DuckDB の行を JSON 安全化する。count(*) 等は BIGINT→JS BigInt になり
 * JSON.stringify で落ちるため Number に変換する。
 */
export function jsonSafeRows(
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const k in r) o[k] = typeof r[k] === "bigint" ? Number(r[k]) : r[k];
    return o;
  });
}

/**
 * 共有接続を取得し、datasets メタテーブルの存在を保証する（冪等）。
 * 接続キャッシュや hot-reload に依存せず、いつ呼ばれてもテーブルがある状態にする。
 * spec 列は後付けなので、既存DBには防御的に ALTER で足す。
 */
async function ensure() {
  const c = await getConnection();
  await c.run(
    `create table if not exists datasets (
       id varchar primary key, name varchar, columns varchar,
       row_count integer, created_at varchar, pipeline_id varchar,
       key_column varchar
     )`,
  );
  // 後付けの列は「無ければ足す」。例外に頼って足すと、トランザクションの中で
  // 呼ばれたときにその失敗が取引全体を巻き添えにする（DuckDB は abort する）。
  const have = new Set(await physicalColumns(c, "datasets"));
  for (const col of ["pipeline_id", "key_column", "folder", "updated_at", "logic_hash", "view_id"])
    if (!have.has(col)) await c.run(`alter table datasets add column ${qid(col)} varchar`);
  // 整理用フォルダ（空フォルダも保持できるよう独立テーブルにする）
  await c.run(`create table if not exists dataset_folders (path varchar primary key)`);
  return c;
}

/** フォルダパスの正規化（前後空白/連続スラッシュ/前後スラッシュを畳む）。 */
function normFolder(path: string): string {
  return path
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .join("/");
}

/** "a/b/c" → ["a","a/b","a/b/c"]（祖先パスを含む）。 */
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
    `insert into datasets (id, name, columns, row_count, created_at, pipeline_id, key_column, folder, updated_at, view_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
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
  if (meta.viewId === undefined) pm.bindNull(10);
  else pm.bindVarchar(10, meta.viewId);
  await pm.run();
}

/** SQL の出力で keyColumn が一意かを検証（重複があれば DuplicateKeyError）。派生データセット用。 */
async function assertUniqueSql(c: Conn, sql: string, keyColumn: string): Promise<void> {
  const r = await c.run(
    `select ${qid(keyColumn)} as k from (${sql}) t
     group by ${qid(keyColumn)} having count(*) > 1 limit 5`,
  );
  const rows = (await r.getRowObjects()) as { k: unknown }[];
  if (rows.length)
    throw new DuplicateKeyError(keyColumn, rows.map((x) => String(x.k ?? "")));
}

/** VARCHAR 列のテーブルを作り、行を挿入する（取込・差し替えで共用）。 */
/** SQL の文字列リテラル。 */
const lit = (s: string) => `'${String(s).replace(/'/g, "''")}'`;

/** テーブルの物理的な列の並び（Appender は名前ではなく順序で書く）。 */
async function physicalColumns(c: Conn, table: string): Promise<string[]> {
  const r = await c.run(`select name from pragma_table_info(${lit(table)})`);
  return ((await r.getRowObjects()) as { name: unknown }[]).map((x) => String(x.name));
}

/**
 * 行をまとめて書き込む（DuckDB の Appender）。
 *
 * 1 行ずつ INSERT すると 2 万行で 36 秒かかる。まとめれば 15ms で終わる。
 * **行を書く処理は必ずこれを通すこと。** ループの中で run() を呼ぶと、
 * 件数が増えた分だけそのまま遅くなる（1 行の追加に 200 秒かかっていた原因）。
 *
 * 値は列名で引き当てるので、呼び出し側が列順を気にしなくてよい
 * （列順に依存して取り違えるのは、取り込みで実際に踏んだ失敗の型）。
 */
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

/** 取込データをスキーマ確定して登録（物理テーブル作成＋メタ記録）。取込元＝spec無し。 */
export async function registerDataset(input: {
  name: string;
  columns: DatasetColumn[];
  rows: Record<string, unknown>[];
}): Promise<DatasetMeta> {
  const key = input.columns[0]?.name; // 既定の主キーは先頭列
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
  // テーブルだけ出来てメタが無い（＝画面に出ない幽霊）を作らない
  return withTransaction(async () => {
    const c = await ensure();
    await writeTable(c, id, input.columns, input.rows);
    await insertMeta(c, meta);
    return meta;
  });
}

/**
 * SQL クエリ結果を新規データセットとして物理化する（変換=加工/結合/ユニオン/集計/型変換の保存）。
 * pipelineId（defs/pipelines の定義）を持つと「再計算できる派生データセット」になる。
 */
export async function createDatasetFromQuery(input: {
  name: string;
  columns: DatasetColumn[];
  sql: string;
  pipelineId?: string;
}): Promise<DatasetMeta> {
  const c = await ensure();
  // パイプライン変換の出力も主キー（先頭列）の一意性を検証する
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
    keyColumn: input.columns[0]?.name, // 既定の主キーは先頭列
  };
  await insertMeta(c, meta);
  return meta;
}

/**
 * ビューを作る（既にあれば差し替える）。**行は 1 件もコピーしない。**
 *
 * 実体は DuckDB の VIEW なので、読むたびに元データセットから合成される。
 * メタには行数も持つが、これは作った時点の数え値（元が変われば次のビルドで合う）。
 *
 * 元データセットの列が揃っていなければ **作らずに投げる** ―― 揃っていないまま
 * 和集合にすると、欠けた列が黙って NULL で埋まり、件数だけ合って中身がずれる。
 */
export async function createOrReplaceView(def: ViewDef): Promise<DatasetMeta> {
  const metas: DatasetMeta[] = [];
  for (const sid of def.sources) {
    const m = await getDatasetMeta(sid);
    if (!m) throw new Error(`元データセットが見つかりません: ${sid}`);
    // ビューの上にビューを重ねない。元を消したときにどこまで壊れるかが追えなくなる。
    if (m.viewId) throw new Error(`ビューは元データセットにできません: ${m.name}`);
    metas.push(m);
  }
  const columns = metas[0].columns;
  const sig = (cs: DatasetColumn[]) => cs.map((c) => `${c.name}:${c.type}`).sort().join("|");
  const want = sig(columns);
  for (const m of metas.slice(1)) {
    if (sig(m.columns) !== want) {
      throw new Error(`元データセットの列が揃っていません: ${metas[0].name} と ${m.name}`);
    }
  }
  for (const col of [...def.primaryKey, ...def.resolveBy, ...(def.deleteColumn ? [def.deleteColumn] : [])]) {
    if (!columns.some((c) => c.name === col)) throw new Error(`列がありません: ${col}`);
  }

  const sql = viewSql(def, tableOf);
  return withTransaction(async () => {
    const c = await ensure();
    const existing = (await listDatasets()).find((d) => d.viewId === def.id);
    const id = existing?.id ?? newId(def.label);
    await c.run(`create or replace view ${qid(tableOf(id))} as ${sql}`);
    const rowCount = await countRows(c, id);
    const now = new Date().toISOString();
    if (existing) {
      const p = await c.prepare(
        `update datasets set name=$1, columns=$2, row_count=$3, updated_at=$4 where id=$5`,
      );
      p.bindVarchar(1, def.label);
      p.bindVarchar(2, JSON.stringify(columns));
      p.bindInteger(3, rowCount);
      p.bindVarchar(4, now);
      p.bindVarchar(5, id);
      await p.run();
      return { ...existing, name: def.label, columns, rowCount, updatedAt: now };
    }
    const meta: DatasetMeta = {
      id,
      name: def.label,
      columns,
      rowCount,
      createdAt: now,
      updatedAt: now,
      keyColumn: def.primaryKey[0] ?? columns[0]?.name,
      viewId: def.id,
    };
    await insertMeta(c, meta);
    return meta;
  });
}

/** ビューを消す（元データセットには触れない）。 */
export async function dropView(viewId: string): Promise<boolean> {
  return withTransaction(async () => {
    const c = await ensure();
    const meta = (await listDatasets()).find((d) => d.viewId === viewId);
    if (!meta) return false;
    await c.run(`drop view if exists ${qid(tableOf(meta.id))}`);
    const p = await c.prepare(`delete from datasets where id=$1`);
    p.bindVarchar(1, meta.id);
    await p.run();
    return true;
  });
}

/** このデータセットを元にしているビュー（消す前に確かめる）。 */
export async function viewsUsing(datasetId: string): Promise<DatasetMeta[]> {
  const all = await listDatasets();
  const views = all.filter((d) => d.viewId);
  if (views.length === 0) return [];
  const defs = (await readDefs("views"))
    .map((d) => viewDef.safeParse(d))
    .flatMap((r) => (r.success ? [r.data] : []));
  return views.filter((v) => defs.find((d) => d.id === v.viewId)?.sources.includes(datasetId));
}

async function countRows(c: Conn, id: string): Promise<number> {
  const r = await c.run(`select count(*)::int as n from ${qid(tableOf(id))}`);
  return Number((((await r.getRowObjects())[0] ?? { n: 0 }) as { n: number }).n);
}

/** 実テーブルを数え直してメタの行数を合わせる。書き込みのたびに必ず通す。 */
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
    // 後付けの列なので、既存の行には入っていない。作成時刻で代用する。
    updatedAt: String(row.updated_at ?? row.created_at),
    logicHash: row.logic_hash == null ? undefined : String(row.logic_hash),
    pipelineId: row.pipeline_id == null ? undefined : String(row.pipeline_id),
    // 既存データ（key_column 未設定）は先頭列を既定の主キーとして扱う
    keyColumn: row.key_column == null ? columns[0]?.name : String(row.key_column),
    folder: row.folder == null ? "" : String(row.folder),
    viewId: row.view_id == null ? undefined : String(row.view_id),
  };
}

/** 登録済みデータセットの一覧（新しい順）。 */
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

/** データセットのメタ（列名・型・spec）を取得。変換の列検証・型引き継ぎ・再計算に使う。 */
export async function getDatasetMeta(id: string): Promise<DatasetMeta | null> {
  return getMeta(id);
}

/**
 * データセットのメタ＋先頭 limit 件。
 *
 * limit は必須。既定値を持たせると「表示用の 200 件」のまま集計や採番に使われ、
 * 黙って足りない答えを返す（勘定科目マスタ 243 件のうち 200 件しか選択肢に出ず、
 * 伝票番号の採番も先頭 200 行の最大値で決まっていた）。
 * 全行を JS に載せずに済む用途は、下の distinctOptions / maxNumberSuffix のように
 * SQL 側で答えを出すこと。
 */
export async function getDataset(
  id: string,
  limit: number,
): Promise<{ meta: DatasetMeta; rows: Record<string, unknown>[] } | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  const c = await ensure();
  // id は datasets メタに実在するもののみ（外部入力を直接テーブル名にしない）
  // __rowid は行の手入力編集（削除）用。列メタには含まれないためテーブル表示には出ない。
  //
  // ビューは行を持たないので rowid が無い（付けても書き戻す先が無い）。
  // __rowid を返さないことで、画面側は「編集できない行」として扱える。
  const r = await c.run(
    meta.viewId
      ? `select * from ${qid(tableOf(id))} limit ${Number(limit)}`
      : `select rowid as __rowid, * from ${qid(tableOf(id))} limit ${Number(limit)}`,
  );
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return { meta, rows };
}

/**
 * 選択肢（値・表示名の組）を SQL で取り出す。マスタ全体を JS に載せない。
 *
 * where は定義で宣言された絞り込み条件で、意味は画面の絞り込み・検証ルールと同じ
 * （lib/ontology/filter.ts）。マスタには小計行や廃止コードのように
 * 「選ばせてはいけない行」が混ざるので、それを外すのはここの役目。
 * 並びはマスタの登録順のまま返す（コードの文字列順にすると 1399 が 171 より前に来る）。
 *
 * 列が見つからないときは投げる。空の選択肢を黙って返すと、定義の書き間違いに気づけない。
 */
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

/**
 * 「接頭辞＋数字」形式の値の最大値と桁数を SQL で求める（伝票番号の採番）。
 * 全行を読んで走査すると台帳が育つほど遅くなり、件数で打ち切ると
 * 使用済みの番号を採番して主キー重複で登録できなくなる。
 */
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

/** 派生データセットを SQL から再構築（再計算）。列・行数メタも更新する。 */
export async function rebuildDataset(
  id: string,
  input: { columns: DatasetColumn[]; sql: string; logicHash?: string },
): Promise<number> {
  const c = await ensure();
  // ビューは行を持たないので、変換の出力にはできない（Foundry のビューと同じ制約）。
  // 書き込めてしまうと「指し示す先」と「書き込む先」が同じになる。
  const target = await getDatasetMeta(id);
  if (target?.viewId) throw new Error(`ビューは変換の出力にできません: ${target.name}`);
  // 再計算後の出力も主キー（先頭列）の一意性を検証（差し替え前に判定＝壊れた状態を残さない）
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

/** データセット名を変更する（パイプライン編集で出力名を変えたとき等）。 */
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

/**
 * 取込データセットに列を足す（server専用）。
 *
 * 要件マップを読み直して属性が増えたとき、入れ物に列が無いと値を入れる道が無い。
 * 反復ヒアリングは本流なので、2 回目以降に属性が増えるのは例外ではない。
 *
 * **足すだけ**。既にある列は触らず、既存行はその列が空のまま残る
 * ―― ここで何か埋めると値の捏造になる。埋めるのは人。
 *
 * 派生データセットには足さない。あちらの列はパイプラインが決めるので、
 * ここで足しても次の再計算で消える（消えたことに誰も気づけない）。
 *
 * 行の履歴には記録しない。あれは行単位の記録（insert/update/delete）で、
 * 列の増減を入れると偽の行変更として一覧に出る。「なぜ増えたか」は
 * オブジェクト化パイプラインの定義（Git）側に残る。
 *
 * 締め（編集ロック）は行を見る仕組みなので、行を触らないここには構造上かからない
 * ―― 締めが守っているのは閉じた期間の**値**で、空の列を足すことは値を変えない。
 */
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

    // 物理列はすべて varchar（取込データセットの既存の作り方と同じ）。
    // 宣言上の型は meta 側だけが持つ。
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

/** 整理用フォルダを設定する（"/" 区切りのパス。空でルートへ移動）。データ本体には影響しない。 */
export async function setFolder(id: string, folder: string): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta) return false;
  const norm = normFolder(folder);
  if (norm) await createFolder(norm); // 移動先フォルダ（と祖先）を確実に存在させる
  const c = await ensure();
  const p = await c.prepare(`update datasets set folder=$1 where id=$2`);
  p.bindVarchar(1, norm);
  p.bindVarchar(2, id);
  await p.run();
  return true;
}

/** 保持しているフォルダパスの一覧（空フォルダを含む）。 */
export async function listFolders(): Promise<string[]> {
  const c = await ensure();
  const r = await c.run(`select path from dataset_folders order by path`);
  return ((await r.getRowObjects()) as { path: unknown }[]).map((x) => String(x.path));
}

/** フォルダを作成する（祖先パスも冪等に作成）。 */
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

/** フォルダを削除する（データセット・サブフォルダを含まない空フォルダのみ）。 */
/**
 * フォルダの名前を変える／別の親へ移す。
 *
 * 名前の変更も移動も、やることは同じ「パスの先頭の付け替え」なので 1 つにしてある。
 * 配下のフォルダと、そこに入っているデータセットの所属も一緒に付け替える ――
 * 片方だけ変えると、画面から消えたように見えるデータセットが出る。
 *
 * 断る場面（自分の中へ移す・同名が既にある・使えない名前）は
 * `lib/folders/path.ts` に寄せてある。リポジトリ側と同じ規則にするため。
 */
export async function repathFolder(
  from: string,
  to: string,
): Promise<{ ok: boolean; reason?: string }> {
  const folders = await listFolders();
  const problem = repathProblem(from, to, folders);
  if (problem) return { ok: false, reason: problem };
  const map = repathMap(folders, from, to);
  if (map.size === 0) return { ok: true }; // 変化なし

  return withTransaction(async () => {
    const c = await ensure();
    // 移動先の親（と祖先）を先に作っておく。無い親の下には置けない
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

/** フォルダの中にあるもの（配下のフォルダと、そこに入っているデータセット）。 */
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

/**
 * フォルダを削除する。
 *
 * **中のデータセットは消さず、1 つ上のフォルダへ移す。**
 * ここはエクスプローラーと意図的に違える ―― フォルダは置き場所の名札であって、
 * データの入れ物ではない。名札を外した拍子に台帳が消えるほうが驚きが大きい。
 *
 * 中身があるときは `withContents` を明示させる。既定で畳めてしまうと、
 * 「空だと思って消したら 50 件が動いていた」が起きる。
 */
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
    // 中のデータセットは親へ。配下のフォルダに入っていたものも同じ場所に集める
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

/** rowid を指定して 1 行読む（履歴の変更前を取るため）。 */
async function readRow(id: string, rowid: number): Promise<Record<string, unknown> | null> {
  const c = await ensure();
  const r = await c.run(
    `select * from ${qid(tableOf(id))} where rowid = ${Number(rowid)} limit 1`,
  );
  const rows = jsonSafeRows((await r.getRowObjects()) as Record<string, unknown>[]);
  return rows[0] ?? null;
}

/** 指定列の値が一致する行をすべて読む（履歴の変更前・グループ置換用）。 */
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

/** 指定列の既存値の集合を返す（主キー重複チェック用）。 */
export async function keyValues(id: string, column: string): Promise<Set<string>> {
  const c = await ensure();
  // column は呼び出し元でメタ実在を検証済みの列名のみ渡すこと（qid でエスケープ）
  const r = await c.run(`select distinct ${qid(column)} as k from ${qid(tableOf(id))}`);
  const rows = (await r.getRowObjects()) as { k: unknown }[];
  return new Set(rows.map((x) => String(x.k ?? "").trim()));
}

/**
 * 指定列の値が一致する行をまとめて削除する。
 * 確定（書き戻し）のやり直しで、古い確定行を捨ててから入れ直すのに使う。
 */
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

/** 取込元データセットに行を追記（手入力・API受信）。 */
export async function appendRows(
  id: string,
  rows: Record<string, unknown>[],
): Promise<DatasetMeta | null> {
  const meta = await getMeta(id);
  if (!meta || rows.length === 0) return meta;
  return withTransaction(async () => {
    await assertNotLocked(id, rows);
    const c = await ensure();
    // 主キー検証: バッチ内の重複＋既存行との重複を拒否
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

/** 取込元データセットの1行を削除（rowid 指定）。 */
export async function deleteRow(
  id: string,
  rowid: number,
  baseRevision?: string,
): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta) return false;
  return withTransaction(async () => {
    const c = await ensure();
    // 行は物理削除するので、消える中身を先に履歴へ写しておく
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

/**
 * 行を 1 件書き換える（訂正）。変更前後を履歴に残す。
 * 主キーの変更は許さない（別の行にすり替わると履歴が追えなくなる）。
 */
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
    // 読んだあとに誰かが直していないか（後勝ちの防止）
    assertFresh(baseRevision, [before], names);
    const after: Record<string, unknown> = {};
    for (const n of names) after[n] = n in values ? values[n] : before[n];

    if (key && String(after[key] ?? "").trim() !== String(before[key] ?? "").trim())
      return { ok: false, error: `主キー「${key}」は変更できません` };

    // 変更前・変更後のどちらかが締め内なら止める（締めをまたぐ移動も防ぐ）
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

/**
 * ある列の値が一致する行のまとまりを、丸ごと差し替える（伝票 1 枚の訂正）。
 * 明細の増減を伴う訂正は 1 行ずつでは表せないので、まとまり単位で置き換える。
 * 履歴には「消えた行」と「入った行」を同じ操作として残す。
 */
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
    // 呼び出したときの姿と違えば止める。伝票 1 枚を 2 人で直すと
    // あとから保存したほうが黙って勝ち、先の訂正が痕跡なく消える。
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

/** 取込元データセットの中身を差し替え（元データ更新）。列は既存のまま行を入れ替える。 */
export async function replaceImportedRows(
  id: string,
  rows: Record<string, unknown>[],
): Promise<DatasetMeta | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  // 主キー検証: 差し替えデータ内での重複を拒否
  const key = meta.keyColumn ?? meta.columns[0]?.name;
  if (key) {
    const dup = internalDuplicates(rows, key);
    if (dup.length) throw new DuplicateKeyError(key, dup);
  }
  return withTransaction(async () => {
    const c = await ensure();
    // 全行入れ替えでも、締めた期の中身が同じなら触れていない
    await assertLockedPartUnchanged(meta, rows);
    await writeTable(c, id, meta.columns, rows);
    // 取込のやり直しは行数が大きい。全行を写すと履歴が肥大するので要約 1 件にする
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

/** 差分マージ（upsert）: 主キーで照合し、一致する行は上書き・不一致の行は追加する。 */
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

  // 新データ内で主キー重複があれば拒否
  const dup = internalDuplicates(rows, key);
  if (dup.length) throw new DuplicateKeyError(key, dup);

  return withTransaction(async () => {
    const c = await ensure();
    // 差分マージが触るのは主キーが一致する行だけ。その範囲で締めを判定する
    const incoming = new Set(rows.map((r) => String(r[key] ?? "").trim()));
    await assertLockedPartUnchanged(meta, rows, (r) =>
      incoming.has(String(r[key] ?? "").trim()),
    );

    // 新データを一時テーブルへまとめて入れ、主キーが一致する既存行を捨てて入れ直す。
    // 1 行ずつ update/insert を撃つと件数に比例して遅くなる（2万行で 36 秒）。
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

      // 入れ替え前に「既にある／新しく増える」を数える（呼び出し側へ返す件数）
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

      // 上書きで消える中身を、消す前に読む（差分マージだけ履歴が空白だった）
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

/** 履歴に 1 行ずつ残す上限。これを超える取込は要約 1 件にする（履歴の肥大を防ぐ）。 */
const HISTORY_DETAIL_LIMIT = 500;

/**
 * 差分マージの履歴。件数が小さければ 1 行ずつ、大きければ要約 1 件。
 * どちらにしても「いつ・誰が・何件を上書きしたか」は必ず残す
 * ―― 記録が無い経路があると、帳簿全体の信用がそこから崩れる。
 */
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

/** データセットを削除（物理テーブル＋メタ）。 */
export async function deleteDataset(id: string): Promise<boolean> {
  const meta = await getMeta(id);
  if (!meta) return false;
  // 指しているビューがあるなら消させない。消すとビューが黙って壊れ、
  // 読んだときに初めて分かる（それまで件数だけ減って見える）。
  if (!meta.viewId) {
    const used = await viewsUsing(id);
    if (used.length > 0) {
      throw new Error(`ビューが使っているため消せません: ${used.map((v) => v.name).join(", ")}`);
    }
  }
  // 締めた期が 1 行でも入っているなら、台帳ごと消すのも「動かす」こと
  const lock = lockFor({ editLocks: await loadEditLocks() }, id);
  if (lock) await assertNotLocked(id, await currentLockedRows(id, lock));
  return withTransaction(async () => {
    const c = await ensure();
    // 台帳ごと消えることも記録に残す。行の削除だけ履歴があって
    // 「データセットごと消した」が残らないなら、履歴は当てにならない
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
