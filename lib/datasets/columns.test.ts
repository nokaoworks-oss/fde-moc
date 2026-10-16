import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";

/**
 * 入れ物に列を足す。
 *
 * 2 回目以降のヒアリングで属性が増えるのは例外ではないので、ここが動かないと
 * 「属性はあるが値を入れる列が無い」が既定の結末になる。
 *
 * **本物の DuckDB に対して**確かめる ―― alter table と メタ(JSON) の整合は
 * 実装の細部に左右されるので、模擬では確認したことにならない。
 */

const dir = path.join(os.tmpdir(), `fdemoc-cols-${Date.now()}`);
process.env.FDEMOC_DATA_DIR = dir;

const store = await import("./store");

afterAll(async () => {
  const { closeAllConnections } = await import("@/lib/ontology/store");
  await closeAllConnections();
  await fs.rm(dir, { recursive: true, force: true });
});

let id = "";

beforeAll(async () => {
  const meta = await store.registerDataset({
    name: "修理受付",
    columns: [
      { name: "id", type: "string" },
      { name: "received_on", type: "date" },
    ],
    rows: [{ id: "R-001", received_on: "2026-10-16" }],
  });
  id = meta.id;
});

describe("addDatasetColumns", () => {
  it("列を足しても、既にある行の値は変わらない（空の列が増えるだけ）", async () => {
    const { added } = await store.addDatasetColumns(id, [
      { name: "symptom", type: "string" },
      { name: "quote_amount", type: "number" },
    ]);
    expect(added).toEqual(["symptom", "quote_amount"]);

    const meta = await store.getDatasetMeta(id);
    expect(meta?.columns.map((c) => c.name)).toEqual([
      "id",
      "received_on",
      "symptom",
      "quote_amount",
    ]);
    const got = await store.getDataset(id, 10);
    expect(got?.rows[0].id).toBe("R-001");
    expect(got?.rows[0].received_on).toBe("2026-10-16");
    // 増えた列は空のまま。何かで埋めるのは値の捏造になる
    expect(got?.rows[0].symptom ?? "").toBe("");
  });

  it("増えた列に値を入れられる", async () => {
    await store.appendRows(id, [
      { id: "R-002", received_on: "2026-10-17", symptom: "水濡れ", quote_amount: "9000" },
    ]);
    const got = await store.getDataset(id, 10);
    const r2 = got?.rows.find((r) => r.id === "R-002");
    expect(r2?.symptom).toBe("水濡れ");
  });

  it("既にある列は二重に足さない（読み直しても安全）", async () => {
    const { added } = await store.addDatasetColumns(id, [{ name: "symptom", type: "string" }]);
    expect(added).toEqual([]);
    const meta = await store.getDatasetMeta(id);
    expect(meta?.columns.filter((c) => c.name === "symptom")).toHaveLength(1);
  });

  it("主キーは動かない（先頭列のまま）", async () => {
    const meta = await store.getDatasetMeta(id);
    expect(meta?.keyColumn).toBe("id");
  });

  it("無いデータセットには足さない", async () => {
    await expect(store.addDatasetColumns("ds_nope", [{ name: "x", type: "string" }])).rejects.toThrow();
  });
});
