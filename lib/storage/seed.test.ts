import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { seedDefsIfEmpty } from "./seed";

/**
 * 定義の初回配布。
 *
 * ここは 2 方向に失敗しうる。
 *  - 配らなさすぎ: 空のボリュームを指したまま起動し、何も無い基盤が出てくる
 *  - 配りすぎ:     起動のたびに上書きし、運用中に作った定義が黙って消える
 * 後者は取り返しがつかないので、条件を明示的に書き下しておく。
 *
 * 元々この判断はコンテナの起動スクリプトにあり、「ディレクトリが無いとき」だけ配っていた。
 * ボリュームが空ディレクトリとして載る構成では配られない。その穴の再発防止も兼ねる。
 */

const ENV = "FDEMOC_DEFS_DIR";
let saved: string | undefined;
let tmp: string;

beforeEach(async () => {
  saved = process.env[ENV];
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "fdemoc-seed-"));
});

afterEach(async () => {
  if (saved === undefined) delete process.env[ENV];
  else process.env[ENV] = saved;
  await fs.rm(tmp, { recursive: true, force: true });
});

describe("配る条件", () => {
  it("置き場の指定が無ければ何もしない（イメージ内の定義をそのまま使う）", async () => {
    delete process.env[ENV];
    const r = await seedDefsIfEmpty();
    expect(r.seeded).toBe(false);
  });

  it("置き場が存在しなければ配る", async () => {
    const target = path.join(tmp, "defs");
    process.env[ENV] = target;
    const r = await seedDefsIfEmpty();
    expect(r.seeded).toBe(true);
    expect((await fs.readdir(target)).length).toBeGreaterThan(0);
  });

  it("置き場が空ディレクトリでも配る（ボリュームは空で載ることがある）", async () => {
    const target = path.join(tmp, "defs");
    await fs.mkdir(target, { recursive: true });
    process.env[ENV] = target;
    const r = await seedDefsIfEmpty();
    expect(r.seeded).toBe(true);
    expect((await fs.readdir(target)).length).toBeGreaterThan(0);
  });

  it("配った中身が実際に読める形で入っている", async () => {
    const target = path.join(tmp, "defs");
    process.env[ENV] = target;
    await seedDefsIfEmpty();
    const objects = await fs.readdir(path.join(target, "objects"));
    expect(objects.some((f) => f.endsWith(".json"))).toBe(true);
  });
});

describe("配らない条件", () => {
  it("既に中身があれば絶対に触らない（運用中の定義を消さない）", async () => {
    const target = path.join(tmp, "defs");
    await fs.mkdir(path.join(target, "objects"), { recursive: true });
    await fs.writeFile(path.join(target, "objects", "mine.json"), "{}", "utf8");
    process.env[ENV] = target;

    const r = await seedDefsIfEmpty();
    expect(r.seeded).toBe(false);
    // 自分で作ったファイルがそのまま残り、見本で埋められていない
    expect(await fs.readdir(path.join(target, "objects"))).toEqual(["mine.json"]);
  });

  it("二度目の起動では配らない（毎回上書きしない）", async () => {
    const target = path.join(tmp, "defs");
    process.env[ENV] = target;
    expect((await seedDefsIfEmpty()).seeded).toBe(true);
    expect((await seedDefsIfEmpty()).seeded).toBe(false);
  });

  it("配布元と配布先が同じなら何もしない（自分自身を上書きしない）", async () => {
    process.env[ENV] = path.join(process.cwd(), "defs");
    const r = await seedDefsIfEmpty();
    expect(r.seeded).toBe(false);
  });
});
