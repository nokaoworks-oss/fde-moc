import { describe, it, expect, afterAll } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";

/**
 * 添付ファイル。本物の DuckDB に対して確かめる
 * （BLOB の往復は、模擬では確認したことにならない）。
 */

const dir = path.join(os.tmpdir(), `fdemoc-records-${Date.now()}`);
process.env.FDEMOC_DATA_DIR = dir;

const store = await import("./store");
const rec = await import("./records");

afterAll(async () => {
  await store.closeAllConnections();
  await fs.rm(dir, { recursive: true, force: true });
});

describe("添付ファイル", () => {
  it("バイト列が往復する（日本語のファイル名も）", async () => {
    const data = new Uint8Array([0, 1, 2, 255, 128]);
    const ref = await rec.saveFile({ name: "見積書.pdf", mime: "application/pdf", data, user: "山田" });
    expect(ref).toMatchObject({ name: "見積書.pdf", size: 5 });
    const got = await rec.getFile(ref.id);
    expect(got?.name).toBe("見積書.pdf");
    expect(Array.from(got?.data ?? [])).toEqual([0, 1, 2, 255, 128]);
    expect(await rec.getFile("none")).toBeNull();
  });

  it("上限を超えるものは受けない", async () => {
    await expect(
      rec.saveFile({ name: "big", mime: "x", data: new Uint8Array(rec.MAX_FILE_BYTES + 1), user: "u" }),
    ).rejects.toThrow(/大きすぎ/);
  });

  it("実在するファイルだけが見つかる", async () => {
    const a = await rec.saveFile({ name: "a", mime: "x", data: new Uint8Array([1]), user: "u" });
    const found = await rec.existingFileIds([a.id, "00000000-0000-0000-0000-000000000000"]);
    expect([...found]).toEqual([a.id]);
    expect((await rec.existingFileIds([])).size).toBe(0);
  });

  it("ファイル名の制御文字・区切り・引用符を除く", () => {
    expect(rec.safeFileName('a/b\\c"d\n.txt')).toBe("a_b_c_d_.txt");
    expect(rec.safeFileName("..")).toBe("file");
    expect(rec.safeFileName("   ")).toBe("file");
    expect(rec.safeFileName("x".repeat(500)).length).toBe(200);
  });
});
