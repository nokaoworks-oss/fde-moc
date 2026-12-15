import { it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { knownTenants } from "./known";

const ENV = "FDEMOC_DATA_DIR";
let saved: string | undefined;
let tmp: string;

beforeEach(async () => {
  saved = process.env[ENV];
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "fdemoc-tenants-"));
  process.env[ENV] = tmp;
});
afterEach(async () => {
  if (saved === undefined) delete process.env[ENV];
  else process.env[ENV] = saved;
  await fs.rm(tmp, { recursive: true, force: true });
});

it("置き場がまだ無くても落ちない（初回起動）", async () => {
  expect(await knownTenants()).toEqual([]);
});

it("作業空間のディレクトリを並べる", async () => {
  for (const t of ["b-corp", "a-corp"]) await fs.mkdir(path.join(tmp, "tenants", t), { recursive: true });
  expect(await knownTenants()).toEqual(["a-corp", "b-corp"]);
});

it("名前として通らないもの・ファイルは拾わない", async () => {
  await fs.mkdir(path.join(tmp, "tenants"), { recursive: true });
  await fs.mkdir(path.join(tmp, "tenants", "ok-corp"));
  await fs.mkdir(path.join(tmp, "tenants", "bad.name"));
  await fs.writeFile(path.join(tmp, "tenants", "stray.txt"), "x", "utf8");
  expect(await knownTenants()).toEqual(["ok-corp"]);
});
