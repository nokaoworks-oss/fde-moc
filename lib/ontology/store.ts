import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";

/**
 * Ontology ストア（DuckDB, server 専用）。
 *
 * 設計の肝: オブジェクトの属性を「物理カラム」にせず、汎用の objects/links
 * テーブルに JSON で保持する。これにより属性追加は定義(defs)の追記だけで完結し、
 * ALTER TABLE もマイグレーションも分岐コードも増えない（＝改修で冗長化しない）。
 * 将来 DWH へ移す場合もこのインターフェースの裏側を差し替えるだけ（ポート&アダプタ）。
 */

export type StoredObject = { id: string; attrs: Record<string, unknown> };
export type StoredLink = {
  from_type: string;
  from_id: string;
  name: string;
  to_type: string;
  to_id: string;
};

// プロジェクト外に置く: 開発時に Turbopack のファイル監視がロック中のDBを読みに行き
// パニックするのを避けるため（os error 32）。取込で随時再構築されるため一時領域で問題ない。
const DB_PATH = path.join(os.tmpdir(), "fdemoc-ontology", "ontology.duckdb");

// Next の dev hot-reload で接続が増えないよう globalThis にキャッシュ
const g = globalThis as unknown as { __ontologyDb?: Promise<DuckDBConnection> };

async function connect(): Promise<DuckDBConnection> {
  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  const instance = await DuckDBInstance.create(DB_PATH);
  const conn = await instance.connect();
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
  return conn;
}

function db(): Promise<DuckDBConnection> {
  if (!g.__ontologyDb) g.__ontologyDb = connect();
  return g.__ontologyDb;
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

/** ダッシュボード集計: ある属性キーでグルーピングして件数を返す */
export async function aggregate(
  type: string,
  attrKey: string,
): Promise<{ key: string; count: number }[]> {
  const objs = await getObjects(type);
  const counts = new Map<string, number>();
  for (const o of objs) {
    const v = o.attrs[attrKey];
    const key = v === undefined || v === null || v === "" ? "(未設定)" : String(v);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([key, count]) => ({ key, count }));
}

/** 横断検索: 属性 JSON にクエリ語を含むオブジェクトを返す */
export async function search(
  q: string,
): Promise<{ type: string; id: string; attrs: Record<string, unknown> }[]> {
  const c = await db();
  const p = await c.prepare(
    "select type, id, attrs from objects where attrs ilike $1 limit 50",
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

/** 既存オブジェクト全件に、ある属性値を設定する（動的追加属性のバックフィル用） */
export async function setAttributeForAll(
  type: string,
  key: string,
  valueFor: (obj: StoredObject) => unknown,
): Promise<number> {
  const objs = await getObjects(type);
  for (const o of objs) {
    o.attrs[key] = valueFor(o);
    await upsertObject(type, o.id, o.attrs);
  }
  return objs.length;
}
