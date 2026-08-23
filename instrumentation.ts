/**
 * サーバ起動時に一度だけ走る（Next の instrumentation 規約）。
 * データの自動バックアップをここで取る ― 人は取り忘れるので、最低限は自動にしておく。
 * DuckDB は Node ランタイム専用なので edge では読み込まない。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { snapshotOnStartup } = await import("@/lib/storage/snapshot");
  await snapshotOnStartup().catch((e) => {
    console.error("[backup] 起動時バックアップに失敗:", e);
  });
}
