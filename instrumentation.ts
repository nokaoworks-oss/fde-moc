/**
 * サーバ起動時に一度だけ走る（Next の instrumentation 規約）。
 * データの自動バックアップをここで取る ― 人は取り忘れるので、最低限は自動にしておく。
 * DuckDB は Node ランタイム専用なので edge では読み込まない。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // 定義の配布はバックアップより先。空のボリュームに定義を用意してから
  // その状態を記録しないと、初回のバックアップが「何も無い」を写してしまう。
  const { seedDefsIfEmpty } = await import("@/lib/storage/seed");
  await seedDefsIfEmpty()
    .then((r) => {
      // 何をしたか（しなかったか）は必ず出す。黙って動くと、定義が出てこないときに
      // 「配られたのか、配られなかったのか」を確かめる手段が無くなる
      console.log(
        r.seeded
          ? `[defs] 初回の定義を配置: ${r.from} -> ${r.to}（${r.files}件）`
          : `[defs] 配置しない: ${r.reason}`,
      );
    })
    .catch((e) => {
      console.error("[defs] 初回配置に失敗:", e);
    });

  const { snapshotOnStartup } = await import("@/lib/storage/snapshot");
  await snapshotOnStartup().catch((e) => {
    console.error("[backup] 起動時バックアップに失敗:", e);
  });
}
