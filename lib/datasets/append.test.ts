import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";

/**
 * 採番と「2 人に渡さない列」。
 *
 * **別サービス化の肝**。判定と書き込みが同じトランザクションに収まっていないと、
 * 同時に押した 2 人が両方「空いている」と見てから両方書き込む。
 * 模擬では確かめたことにならないので、本物の DuckDB に当てる。
 */

const dir = path.join(os.tmpdir(), `fdemoc-append-${Date.now()}`);
process.env.FDEMOC_DATA_DIR = dir;

const store = await import("./store");
const { appendWithKey } = await import("./append");

afterAll(async () => {
  const { closeAllConnections } = await import("@/lib/ontology/store");
  await closeAllConnections();
  await fs.rm(dir, { recursive: true, force: true });
});

let id = "";

beforeAll(async () => {
  const meta = await store.registerDataset({
    name: "予約",
    columns: [
      { name: "receipt", type: "string" },
      { name: "slot", type: "string" },
      { name: "name", type: "string" },
    ],
    rows: [],
  });
  id = meta.id;
});

const rows = async () =>
  ((await store.getDataset(id, 100))?.rows ?? []) as Record<string, unknown>[];

describe("採番", () => {
  it("接頭辞つきの連番を振る", async () => {
    const r = await appendWithKey({
      dataset: id,
      row: { slot: "10:00", name: "田中" },
      key: { column: "receipt", prefix: "B" },
    });
    expect(r).toEqual({ ok: true, key: "B0001" });
  });

  it("続きの番号になる", async () => {
    const r = await appendWithKey({
      dataset: id,
      row: { slot: "11:00", name: "鈴木" },
      key: { column: "receipt", prefix: "B" },
    });
    expect(r).toEqual({ ok: true, key: "B0002" });
  });
});

describe("2 人に渡さない列", () => {
  it("先に取られていたら、どの列かを返す（全部やり直させない）", async () => {
    const r = await appendWithKey({
      dataset: id,
      row: { slot: "10:00", name: "佐藤" },
      key: { column: "receipt", prefix: "B" },
      unique: ["slot"],
    });
    expect(r).toEqual({ ok: false, taken: "slot" });
    // 断られた行は入っていない
    expect((await rows()).filter((x) => x.name === "佐藤")).toHaveLength(0);
  });

  it("空いていれば取れる", async () => {
    const r = await appendWithKey({
      dataset: id,
      row: { slot: "12:00", name: "佐藤" },
      key: { column: "receipt", prefix: "B" },
      unique: ["slot"],
    });
    expect(r).toEqual({ ok: true, key: "B0003" });
  });

  it("同時に押しても 1 人しか取れない", async () => {
    const attempt = (name: string) =>
      appendWithKey({
        dataset: id,
        row: { slot: "15:00", name },
        key: { column: "receipt", prefix: "B" },
        unique: ["slot"],
      });
    const results = await Promise.all([attempt("A"), attempt("B"), attempt("C")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && "taken" in r)).toHaveLength(2);
    expect((await rows()).filter((x) => x.slot === "15:00")).toHaveLength(1);
  });
});

describe("書けない場合", () => {
  it("無いデータセットには書かない", async () => {
    const r = await appendWithKey({ dataset: "ds_nope", row: { a: "1" } });
    expect(r).toMatchObject({ ok: false });
    expect("error" in r && r.error).toContain("ありません");
  });

  it("無い列を黙って落とさない", async () => {
    const r = await appendWithKey({ dataset: id, row: { slot: "9:00", memo: "x" } });
    expect("error" in r && r.error).toContain("列がありません: memo");
  });

  it("unique に無い列を指定したら断る（守っているつもりで守れない）", async () => {
    const r = await appendWithKey({
      dataset: id,
      row: { slot: "9:00" },
      unique: ["room"],
    });
    expect("error" in r && r.error).toContain("列がありません: room");
  });

  it("採番しない指定なら、そのまま書く", async () => {
    const r = await appendWithKey({ dataset: id, row: { receipt: "X1", slot: "20:00" } });
    expect(r).toEqual({ ok: true });
    expect((await rows()).some((x) => x.receipt === "X1")).toBe(true);
  });
});
