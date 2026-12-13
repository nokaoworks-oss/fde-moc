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

/**
 * Ontology ストア（DuckDB, server 専用）。
 *
 * 設計の肝: オブジェクトの属性を「物理カラム」にせず、汎用の objects/links
 * テーブルに JSON で保持する。これにより属性追加は定義(defs)の追記だけで完結し、
 * ALTER TABLE もマイグレーションも分岐コードも増えない（＝改修で冗長化しない）。
 * 将来 DWH へ移す場合もこのインターフェースの裏側を差し替えるだけ（ポート&アダプタ）。
 *
 * もう一つの肝: DB ファイルを「コントロール」と「データ」に分ける。データ側はブランチ
 * ごとに独立した DB ファイルを持つため、ブランチ上の取込・変換・オブジェクト化は main を
 * 一切汚さない（検証用や誤りのデータを安心して扱える）。接続の解決はこのファイルに閉じて
 * いるので、datasets/pipeline/rules などの下流ストアは無改修でブランチ対応になる。
 */

export type StoredObject = { id: string; attrs: Record<string, unknown> };
export type StoredLink = {
  from_type: string;
  from_id: string;
  name: string;
  to_type: string;
  to_id: string;
};

/** 全ブランチ共通（branches/proposals/builds/issues）。作業空間ごとに独立。 */
const controlDbPath = async () => path.join(await dbDir(), CONTROL_DB);

/** ブランチのデータDB（objects/links/datasets/ds_<id>）。作業空間ごとに独立。 */
async function dataDbPath(branch: string): Promise<string> {
  return path.join(await dbDir(), branchDbFile(branch));
}

const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sqlId = (s: string) => `"${s.replace(/"/g, '""')}"`;

type Handle = { instance: DuckDBInstance; conn: DuckDBConnection };

// Next の dev hot-reload で接続が増えないよう globalThis にキャッシュ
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

/** 接続中のDB全体を新しいDBファイルへ複製する（DuckDB ネイティブの COPY FROM DATABASE）。 */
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

/**
 * 接続をファイルパスで引く。
 *
 * キーは必ず **フルパス**にする。ブランチ名だけをキーにすると、別の作業空間の
 * 同名ブランチが同じ接続を掴み、他社のデータを開いてしまう。
 */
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

/** ブランチを明示したデータDB接続（ブランチ複製など横断操作用）。server専用。 */
export async function getDataConnection(branch: string): Promise<DuckDBConnection> {
  return (await cached(await dataDbPath(branch), initData)).conn;
}

/** 全ブランチ共通のコントロールDB接続（branches/proposals/builds/issues）。server専用。 */
export async function getControlConnection(): Promise<DuckDBConnection> {
  return (await cached(await controlDbPath())).conn;
}

/**
 * トランザクション中の専用接続。中にいる間は getConnection() がこれを返すので、
 * 下流のストア（datasets / history / rules …）は無改修でトランザクションに乗る。
 */
const txConn = new AsyncLocalStorage<DuckDBConnection>();

/** 現在ブランチのデータDB接続。datasets ストア等が同一DBを使うため共有する。server専用。 */
export async function getConnection(): Promise<DuckDBConnection> {
  const tx = txConn.getStore();
  if (tx) return tx;
  return getDataConnection(await currentBranch());
}

/** いまトランザクションの中か（呼び出し側の判定用。入れ子を数えない）。 */
export function inTransaction(): boolean {
  return txConn.getStore() !== undefined;
}

// トランザクションは直列化する。1 本の接続で BEGIN/COMMIT を重ねると、
// 別のリクエストの書き込みまで巻き込んで戻してしまう。
//
// ただし直列化は **DB ファイル単位**にする。1 本のキューにすると、
// 別の作業空間・別のブランチ（＝別ファイル）の書き込みまで順番待ちになり、
// 利用者が増えるほど関係のない他人を待つ。守りたいのは「同じファイルに
// 同時に 2 つの BEGIN を出さない」ことだけ。
const txQueues = new Map<string, Promise<unknown>>();

/**
 * ひとまとまりの書き込みを「全部通るか、何も残らないか」にする（server専用）。
 *
 * 行の書き込み・履歴の記録・件数の更新は 3 つの文に分かれている。途中で落ちると
 * 「行は入ったが履歴が無い」「件数だけずれた」状態が残り、しかも誰も気づかない。
 * 帳簿で一番まずいのは、壊れたことが分からないまま使われることなので、
 * **書き込み関数は必ずこれで包む**。
 *
 * 実装上の約束:
 *  - 専用接続を取り、その中の getConnection() は全部その接続を返す（ALS）。
 *  - 入れ子は外側に合流する（内側で commit しない）。
 *  - 同時に走らないよう直列化する。DuckDB は 1 プロセス 1 書き手なので、
 *    ここで待たせるほうが競合エラーより扱いやすい。
 */
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (txConn.getStore()) return fn(); // 入れ子は外側のトランザクションに合流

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

/**
 * ブランチ作成時に親のデータDBを丸ごと複製する（＝ブランチはデータごと独立する）。
 * 同名の残骸があれば捨ててから複製する（削除済みブランチのデータを蘇らせない）。
 */
export async function forkBranchData(from: string, to: string): Promise<void> {
  const target = await dataDbPath(to);
  await dropBranchData(to);
  await copyDatabase(await getDataConnection(from), target);
}

/** ブランチ削除時にデータDBを破棄する（main は対象外）。 */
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

/**
 * 全DBを別ディレクトリへ複製する（バックアップの実体）。
 *
 * OS のファイルコピーは使わない。Windows では DuckDB が掴んでいるファイルが
 * EBUSY になるうえ、WAL 未反映分を取り逃す。DuckDB の COPY FROM DATABASE なら
 * 稼働中のまま、WAL 込みの一貫した状態を単一ファイルとして書き出せる。
 */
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

/** 全DB接続を閉じる（ファイルを差し替える復元操作の前に必要）。次のアクセスで開き直す。 */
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

/**
 * ある型のインスタンスとリンクを全部消す（型そのものの削除に使う）。
 * リンクは両方向（この型から出るもの・この型へ入るもの）を消す ―― 片方だけ残すと
 * 存在しない相手を指す壊れたリンクになる。
 */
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

/**
 * 指定型のうち、渡した ID 群に含まれないインスタンスを削除する（洗い替え）。
 * パイプラインが唯一の生成元である型（仕訳・伝票など）で、元データから消えた行を
 * オントロジー側にも反映するために使う。リンクも併せて落とす。
 */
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

/** 指定オブジェクトの指定リンク名の辺を削除（再実行で重複させないための洗い替え用）。 */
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

/**
 * インスタンスをまとめて書く。
 *
 * 1 件ずつ upsert すると、件数に比例してそのまま遅くなる（2万件で 36 秒。
 * 仕訳を 1 行足すだけで 200 秒かかっていた原因がこれ）。一時テーブルへ
 * Appender で流し込み、当たる行を消してから入れ直す＝ SQL 3 文で終わる。
 *
 * 属性のマージ（既存を残してマップ分だけ上書き）は呼び出し側の責任。
 * ここは「渡された内容でその ID を置く」だけを行う。
 */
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

/** 指定した元インスタンス群から出る、その名前のリンクをまとめて消す（洗い替えの前半）。 */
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

/** リンクをまとめて張る（洗い替えの後半）。 */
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

/**
 * 先頭から `limit` 件だけ読む。**画面に一覧を出すときは必ずこちらを使う。**
 *
 * `getObjects` は全行をメモリに載せ、画面はそれを全部 HTML にする。
 * 43 件で HTML が 232KB だったので、1 万件なら数十 MB になる
 * ―― 災害の規模が大きいほど開けなくなる、という最悪の壊れ方をする。
 *
 * 全行が要る処理（ルールの再計算・書き出し・検証）は `getObjects` のままでよい。
 * あちらは人が待っている画面ではないし、全行を見ないと答えが出ない。
 */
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

/** その型の件数。一覧を絞ったときに「全体で何件か」を出すために要る。 */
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

/**
 * objects テーブルへの問い合わせを実行する（SQL は呼び出し側が組み立てる）。
 *
 * 集計を全件 JS へ運んでから行うと件数に比例して遅くなるので、DB に計算させるための口。
 * 値はすべてパラメータで渡す（SQL に埋め込まない）。
 * 組み立ては純関数側（lib/dashboard/sql.ts）にあり、ここは実行だけを受け持つ。
 */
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

/** ある型から出る、その名前のリンクを全部返す（多数の起点をまとめて辿るため）。 */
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

/** 横断検索で DB から取る最大件数。権限で落とす前の数。 */
export const SEARCH_LIMIT = 50;

/** 横断検索: 属性 JSON にクエリ語を含むオブジェクトを返す */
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
