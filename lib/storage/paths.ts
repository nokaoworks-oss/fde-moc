import path from "path";
import os from "os";
import { currentTenant } from "@/lib/tenants/context";
import { LOCAL_TENANT } from "@/lib/tenants/id";

/**
 * 永続データの置き場所（server専用）。DB・ブランチ作業用 Git・スナップショットの
 * 物理パスをここ 1 箇所に集約する。
 *
 * なぜ os.tmpdir() をやめたか: 一時領域は OS のディスククリーンアップが消しにいく。
 * 実業務のデータ（会計仕訳など）を置いておける場所ではない。
 *
 * なぜプロジェクト内に置かないか: dev の Turbopack がロック中の DuckDB を読みに行き
 * パニックする（os error 32）。よってプロジェクト外・かつ永続、が要件になる。
 *
 * FDEMOC_DATA_DIR で上書きできる。運用時はここをバックアップ対象・別ドライブに向ける。
 *
 * ここが作業空間（テナント）分離の唯一のチョークポイントでもある。
 * 呼び出し側にテナントを配らず、パスの解決だけで分けることで、ストア・エンジン・
 * 画面はすべて無改修のまま複数テナントに載る。
 *
 * 単体インストール（LOCAL_TENANT）のパスは分離を入れる前と完全に同じにしてある。
 * 変えると、既に手元にあるデータと定義が突然「無かったこと」になる。
 */

/** 全テナント共通の親。ここより下をバックアップ対象にする。 */
function baseRoot(): string {
  const env = process.env.FDEMOC_DATA_DIR;
  if (env) return path.resolve(env);
  const base =
    process.platform === "win32"
      ? (process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"))
      : (process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"));
  return path.join(base, "fdemoc");
}

/** 作業空間ごとの持ち物が並ぶ場所。運用が横断するとき（バックアップ等）に要る。 */
export const tenantsRoot = () => path.join(baseRoot(), "tenants");

/** テナントの持ち物の親。単体インストールは従来どおり直下に置く。 */
export function dataRootFor(tenant: string): string {
  return tenant === LOCAL_TENANT
    ? baseRoot()
    : path.join(baseRoot(), "tenants", tenant);
}

/** 現在の作業空間の親。 */
export async function dataRoot(): Promise<string> {
  return dataRootFor(await currentTenant());
}

/**
 * 一般公開のページを **静的 HTML として書き出す場所**。
 *
 * ここを別サーバ（nginx / Cloudflare / 静的ホスティング）に配ると、
 * 公開側には **アプリも DB も要らない** ―― 住民のアクセスが集中しても
 * 職員の業務画面は巻き添えにならないし、公開側から被災者台帳には
 * 物理的に届かない。`FDEMOC_PUBLIC_DIR` で場所を変えられる。
 */
export function publishDirFor(tenant: string): string {
  return process.env.FDEMOC_PUBLIC_DIR ?? path.join(dataRootFor(tenant), "public");
}

/** DuckDB 本体（control.duckdb / data-<branch>.duckdb）。 */
export const dbDirFor = (tenant: string) => path.join(dataRootFor(tenant), "db");
export async function dbDir(): Promise<string> {
  return dbDirFor(await currentTenant());
}

/**
 * main の defs（宣言的定義）の実体。
 *
 * 単体インストールの既定は開発時と同じくプロジェクト内の defs/ ―「Git が唯一の真実」を
 * 保つため。コンテナで動かす場合、defs がイメージ内にあると再デプロイのたびに
 * 本番で作った型・業務アプリが消えるので FDEMOC_DEFS_DIR で永続ボリュームを指す。
 *
 * 複数テナントではプロジェクトの defs/ を **絶対に共有しない**（他社の定義が見える）。
 * テナントごとに空から始める ―― 見本の定義を配ると、使っていない型が最初から
 * 並んだ状態になり、どれが自分たちのものか分からなくなる。
 */
export function defsRootFor(tenant: string): string {
  if (tenant !== LOCAL_TENANT) return path.join(dataRootFor(tenant), "defs");
  const env = process.env.FDEMOC_DEFS_DIR;
  return env ? path.resolve(env) : path.join(process.cwd(), "defs");
}
export async function defsRoot(): Promise<string> {
  return defsRootFor(await currentTenant());
}

/** defs のブランチ作業用 Git（bare ＋ worktree）。 */
export const defsGitRootFor = (tenant: string) =>
  path.join(dataRootFor(tenant), "defs-git");
export async function defsGitRoot(): Promise<string> {
  return defsGitRootFor(await currentTenant());
}

/** 世代バックアップの保存先。 */
export const snapshotRootFor = (tenant: string) =>
  path.join(dataRootFor(tenant), "snapshots");
export async function snapshotRoot(): Promise<string> {
  return snapshotRootFor(await currentTenant());
}

/**
 * テナントのデータ本体が、どのファイルで構成されるか。
 *
 * **置き場の構成を知るのはこのファイルだけ**にする。以前は DuckDB のファイル名と
 * 拡張子の判定が `lib/ontology/store.ts` と `lib/storage/snapshot.ts` に分かれて
 * 入っていて、片方だけ直すと **バックアップから漏れるファイルが出る**（WAL を
 * 取りこぼすと、復元したデータが最後の書き込みだけ古い状態になる）。
 *
 * 製品版では持ち主が DuckDB のファイルでなくなる（Aurora ＋ S3）。
 * そのとき書き換えるのはここで、呼び出し側は構成を知らないので触らずに済む。
 */

/** 作業空間そのものの台帳（ブランチ一覧・データセットの目録）。 */
export const CONTROL_DB = "control.duckdb";

/** ブランチごとの業務データ。 */
export function branchDbFile(branch: string): string {
  return `data-${encodeURIComponent(branch)}.duckdb`;
}

/** 台帳かどうか。 */
export const isControlDb = (name: string) => name === CONTROL_DB;

/** データ本体のファイルか（WAL を除く）。 */
export const isDbFile = (name: string) => name.endsWith(".duckdb");

/**
 * 退避・復元で持ち運ぶべきファイルか。**WAL を含める。**
 * 本体だけ写すと、未反映の書き込みが落ちる。
 */
export const isDbOrWalFile = (name: string) =>
  name.endsWith(".duckdb") || name.endsWith(".duckdb.wal");
