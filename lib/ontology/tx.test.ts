import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";

const dir = path.join(os.tmpdir(), `fdemoc-tx-${Date.now()}`);
process.env.FDEMOC_DATA_DIR = dir;

const store = await import("./store");

async function count(): Promise<number> {
  const c = await store.getConnection();
  const r = await c.run("select count(*)::int as n from tx_probe");
  return Number(((await r.getRowObjects())[0] as { n: number }).n);
}

beforeAll(async () => {
  const c = await store.getConnection();
  await c.run("create table if not exists tx_probe (v varchar)");
  await c.run("delete from tx_probe");
});

afterAll(async () => {
  await store.closeAllConnections();
  await fs.rm(dir, { recursive: true, force: true });
});

describe("withTransaction", () => {
  it("最後まで通れば残る", async () => {
    await store.withTransaction(async () => {
      const c = await store.getConnection();
      await c.run("insert into tx_probe values ('a')");
    });
    expect(await count()).toBe(1);
  });

  it("途中で落ちれば、その前に書いた分も残らない", async () => {
    await expect(
      store.withTransaction(async () => {
        const c = await store.getConnection();
        await c.run("insert into tx_probe values ('b')");
        await c.run("insert into tx_probe values ('c')");
        throw new Error("途中で失敗");
      }),
    ).rejects.toThrow("途中で失敗");
    expect(await count()).toBe(1);
  });

  it("中では getConnection がトランザクション用の接続を返す", async () => {
    await store.withTransaction(async () => {
      expect(store.inTransaction()).toBe(true);
    });
    expect(store.inTransaction()).toBe(false);
  });

  it("入れ子は外側に合流する（内側だけ確定しない）", async () => {
    await expect(
      store.withTransaction(async () => {
        const c = await store.getConnection();
        await c.run("insert into tx_probe values ('outer')");
        await store.withTransaction(async () => {
          const inner = await store.getConnection();
          await inner.run("insert into tx_probe values ('inner')");
        });
        throw new Error("外側で失敗");
      }),
    ).rejects.toThrow("外側で失敗");
    expect(await count()).toBe(1);
  });

  it("失敗しても次のトランザクションは続けられる（直列化が詰まらない）", async () => {
    await store.withTransaction(async () => {
      const c = await store.getConnection();
      await c.run("insert into tx_probe values ('d')");
    });
    expect(await count()).toBe(2);
  });
});
