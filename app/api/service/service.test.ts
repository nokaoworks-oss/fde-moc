import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";

/**
 * 別サービス向けの入口（4 本）。
 *
 * ここは **こちらが配ったサービスだけ**が通る経路で、人のログインを持たない。
 * 確かめたいのは次の 2 つ。
 *  - 合言葉が無ければ、何も返さない（データの形すら教えない）
 *  - 予約の排他が、HTTP 越しでも 1 本の呼び出しで成立する
 */

const dir = path.join(os.tmpdir(), `fdemoc-service-${Date.now()}`);
process.env.FDEMOC_DATA_DIR = dir;
const TOKEN = "service-token-for-tests";
process.env.FDEMOC_SERVICE_TOKEN = TOKEN;

const store = await import("@/lib/datasets/store");
const rowsRoute = await import("./rows/route");
const valuesRoute = await import("./values/route");
const optionsRoute = await import("./options/route");
const datasetsRoute = await import("./datasets/route");

afterAll(async () => {
  const { closeAllConnections } = await import("@/lib/ontology/store");
  await closeAllConnections();
  await fs.rm(dir, { recursive: true, force: true });
  delete process.env.FDEMOC_SERVICE_TOKEN;
});

let id = "";

beforeAll(async () => {
  const meta = await store.registerDataset({
    name: "相談の予約",
    columns: [
      { name: "receipt", type: "string" },
      { name: "slot", type: "string" },
      { name: "line_user", type: "string" },
    ],
    rows: [],
  });
  id = meta.id;
});

const post = (url: string, body: unknown, token?: string) =>
  new Request(`http://localhost/api/service/${url}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

const get = (token?: string) =>
  new Request("http://localhost/api/service/datasets", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

describe("合言葉", () => {
  it("無ければ 4 本とも 401", async () => {
    expect((await datasetsRoute.GET(get())).status).toBe(401);
    expect((await rowsRoute.POST(post("rows", { dataset: id, row: {} }))).status).toBe(401);
    expect(
      (await valuesRoute.POST(post("values", { dataset: id, column: "slot" }))).status,
    ).toBe(401);
    expect(
      (
        await optionsRoute.POST(
          post("options", { dataset: id, valueColumn: "slot", labelColumn: "slot" }),
        )
      ).status,
    ).toBe(401);
  });

  it("違う合言葉も 401", async () => {
    expect((await datasetsRoute.GET(get("wrong"))).status).toBe(401);
  });

  it("壊れた入力でも、合言葉が無ければ入力の形を教えない", async () => {
    const res = await rowsRoute.POST(post("rows", { nonsense: true }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });
});

describe("入れ物の一覧", () => {
  it("名前と列は返すが、行の中身は返さない", async () => {
    const d = await (await datasetsRoute.GET(get(TOKEN))).json();
    const ds = d.datasets.find((x: { id: string }) => x.id === id);
    expect(ds).toMatchObject({ name: "相談の予約", derived: false });
    expect(ds.columns).toEqual(["receipt", "slot", "line_user"]);
    expect(JSON.stringify(d)).not.toContain("rows");
  });
});

describe("行を足す", () => {
  it("採番して書ける", async () => {
    const res = await rowsRoute.POST(
      post("rows", {
        dataset: id,
        row: { slot: "10:00", line_user: "U1" },
        key: { column: "receipt", prefix: "B" },
        unique: ["slot"],
      }, TOKEN),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, key: "B0001" });
  });

  it("先に取られていたら 409 と、どの列かを返す", async () => {
    const res = await rowsRoute.POST(
      post("rows", {
        dataset: id,
        row: { slot: "10:00", line_user: "U2" },
        key: { column: "receipt", prefix: "B" },
        unique: ["slot"],
      }, TOKEN),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ taken: "slot" });
  });

  it("同時に呼ばれても 1 本しか通らない", async () => {
    const call = (u: string) =>
      rowsRoute.POST(
        post("rows", {
          dataset: id,
          row: { slot: "16:00", line_user: u },
          key: { column: "receipt", prefix: "B" },
          unique: ["slot"],
        }, TOKEN),
      );
    const res = await Promise.all([call("U3"), call("U4"), call("U5")]);
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(2);
  });

  it("無い列は黙って落とさない", async () => {
    const res = await rowsRoute.POST(
      post("rows", { dataset: id, row: { slot: "9:00", memo: "x" } }, TOKEN),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("memo");
  });
});

describe("値の取り出し", () => {
  it("重複を畳んで返す", async () => {
    const res = await valuesRoute.POST(
      post("values", { dataset: id, column: "line_user" }, TOKEN),
    );
    const d = await res.json();
    expect(d.values).toContain("U1");
    expect(new Set(d.values).size).toBe(d.values.length);
  });

  it("条件で絞れる", async () => {
    const res = await valuesRoute.POST(
      post(
        "values",
        { dataset: id, column: "line_user", where: [{ attribute: "slot", value: "10:00" }] },
        TOKEN,
      ),
    );
    expect((await res.json()).values).toEqual(["U1"]);
  });
});
