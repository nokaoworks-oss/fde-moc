import path from "path";
import os from "os";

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
 */
export function dataRoot(): string {
  const env = process.env.FDEMOC_DATA_DIR;
  if (env) return path.resolve(env);
  const base =
    process.platform === "win32"
      ? (process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"))
      : (process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"));
  return path.join(base, "fdemoc");
}

/** DuckDB 本体（control.duckdb / data-<branch>.duckdb）。 */
export const dbDir = () => path.join(dataRoot(), "db");

/**
 * main の defs（宣言的定義）の実体。
 *
 * 既定は開発時と同じくプロジェクト内の defs/ ―「Git が唯一の真実」を保つため。
 * ただしコンテナで動かす場合、defs がイメージ内にあると再デプロイのたびに
 * 本番で作った型・業務アプリが消える。その場合は FDEMOC_DEFS_DIR で
 * 永続ボリュームを指す（初回起動時にイメージ内の defs で初期化する）。
 */
export function defsRoot(): string {
  const env = process.env.FDEMOC_DEFS_DIR;
  return env ? path.resolve(env) : path.join(process.cwd(), "defs");
}

/** defs のブランチ作業用 Git（bare ＋ worktree）。 */
export const defsGitRoot = () => path.join(dataRoot(), "defs-git");

/** 世代バックアップの保存先。 */
export const snapshotRoot = () => path.join(dataRoot(), "snapshots");
