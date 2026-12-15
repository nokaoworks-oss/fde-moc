export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { seedDefsIfEmpty } = await import("@/lib/storage/seed");
  await seedDefsIfEmpty()
    .then((r) => {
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
  const { runWithTenant } = await import("@/lib/tenants/context");
  const { LOCAL_TENANT } = await import("@/lib/tenants/id");
  const { knownTenants } = await import("@/lib/tenants/known");

  for (const tenant of [LOCAL_TENANT, ...(await knownTenants())]) {
    await runWithTenant(tenant, () => snapshotOnStartup()).catch((e) => {
      console.error(`[backup] 起動時バックアップに失敗 (${tenant}):`, e);
    });
  }
}
