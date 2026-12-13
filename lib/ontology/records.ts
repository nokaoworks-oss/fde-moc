import { randomUUID } from "node:crypto";
import { bytesFromBlobValue, type DuckDBValue } from "@duckdb/node-api";
import type { DuckDBConnection } from "@duckdb/node-api";
import { getConnection } from "@/lib/ontology/store";
import type { FileRef } from "@/lib/dashboard/fields";

/**
 * 添付ファイルの実体（server 専用）。
 *
 * 登録アプリの「添付ファイル」項目の値は、ここに置いたファイルへの参照（id・名前・大きさ）を
 * JSON で持つ。実体はデータ DB の表に置くので、ブランチ・バックアップに一緒に付いてくる。
 */

/**
 * 表はここで用意する（store.ts の初期化には足さない）。初期化は接続を開いた最初の 1 回だけで、
 * 既に開いている接続・既にある DB ファイルには届かない。毎回の `if not exists` は軽い。
 */
async function conn(): Promise<DuckDBConnection> {
  const c = await getConnection();
  await c.run(
    `create table if not exists record_files (
       id varchar primary key, name varchar, size bigint, mime varchar,
       data blob, created_by varchar, created_at varchar
     )`,
  );
  return c;
}

const asStr = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

/** 添付ファイル 1 つの上限。データ DB に置くので、大きいものは受けない。 */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** ファイル名から、保存・応答ヘッダーで困る文字（制御文字・パス区切り・引用符）を除く。 */
export function safeFileName(name: string): string {
  let out = "";
  for (const ch of name) {
    const c = ch.codePointAt(0) ?? 0;
    out += c < 0x20 || c === 0x7f || "/\\\"".includes(ch) ? "_" : ch;
  }
  out = out.trim().slice(0, 200);
  return out === "" || out === "." || out === ".." ? "file" : out;
}

export async function saveFile(input: {
  name: string;
  mime: string;
  data: Uint8Array;
  user: string;
}): Promise<FileRef> {
  if (input.data.byteLength > MAX_FILE_BYTES)
    throw new Error(`ファイルが大きすぎます（上限 ${MAX_FILE_BYTES / 1024 / 1024}MB）`);
  const id = randomUUID();
  const name = safeFileName(input.name);
  const c = await conn();
  const p = await c.prepare("insert into record_files values ($1,$2,$3,$4,$5,$6,$7)");
  p.bindVarchar(1, id);
  p.bindVarchar(2, name);
  p.bindBigInt(3, BigInt(input.data.byteLength));
  p.bindVarchar(4, input.mime);
  p.bindBlob(5, input.data);
  p.bindVarchar(6, input.user);
  p.bindVarchar(7, new Date().toISOString());
  await p.run();
  return { id, name, size: input.data.byteLength };
}

export async function getFile(
  id: string,
): Promise<{ name: string; mime: string; data: Uint8Array } | null> {
  const c = await conn();
  const p = await c.prepare("select name, mime, data from record_files where id = $1");
  p.bindVarchar(1, id);
  const r = (await (await p.run()).getRowObjects())[0] as
    | { name: unknown; mime: unknown; data: DuckDBValue }
    | undefined;
  if (!r) return null;
  return { name: asStr(r.name), mime: asStr(r.mime), data: bytesFromBlobValue(r.data) };
}

/** 添付の実在確認（記録に、存在しないファイルの参照を書かせない）。 */
export async function existingFileIds(ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const c = await conn();
  const p = await c.prepare(
    `select id from record_files where list_contains(string_split($1, ','), id)`,
  );
  p.bindVarchar(1, ids.join(","));
  return new Set(((await (await p.run()).getRowObjects()) as { id: string }[]).map((r) => r.id));
}
