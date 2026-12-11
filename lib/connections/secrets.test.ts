import { describe, it, expect } from "vitest";
import { resolveHeaders, literalSecretHeaders, secretLookup } from "./secrets";
import { runWithTenant } from "@/lib/tenants/context";
import { LOCAL_TENANT } from "@/lib/tenants/id";

/** 環境変数の代わりの読み出し口。製品版では Secrets Manager がここに入る。 */
const from = (map: Record<string, string>) => async (name: string) => map[name];

describe("ヘッダの解決", () => {
  it("直接の値はそのまま送る", async () => {
    expect(await resolveHeaders([{ key: "Accept", value: "application/json" }], from({})))
      .toEqual({ Accept: "application/json" });
  });

  it("valueFrom は環境変数から読む", async () => {
    expect(await resolveHeaders([{ key: "Authorization", value: "", valueFrom: "MY_KEY" }], from({ MY_KEY: "Bearer abc" })))
      .toEqual({ Authorization: "Bearer abc" });
  });

  it("環境変数が無ければ、空で送らずに止める", async () => {
    await expect(resolveHeaders([{ key: "Authorization", value: "", valueFrom: "MY_KEY" }], from({})))
      .rejects.toThrow(/MY_KEY/);
  });

  it("空文字の環境変数も「未設定」として止める（空ヘッダを投げない）", async () => {
    await expect(resolveHeaders([{ key: "Authorization", value: "", valueFrom: "MY_KEY" }], from({ MY_KEY: "" })))
      .rejects.toThrow(/MY_KEY/);
  });

  it("足りないものを全部挙げる（1 つ直すたびに試す羽目にしない）", async () => {
    const run = () =>
      resolveHeaders(
        [
          { key: "A", value: "", valueFrom: "K1" },
          { key: "B", value: "", valueFrom: "K2" },
        ],
        from({}),
      );
    await expect(run()).rejects.toThrow(/K1/);
    await expect(run()).rejects.toThrow(/K2/);
  });

  it("例外に値そのものを混ぜない（名前だけ）", async () => {
    // 投げなかったら素通りしてしまうので、投げることも確かめる
    await expect(
      resolveHeaders([{ key: "Authorization", value: "", valueFrom: "K" }], from({ OTHER: "秘密" })),
    ).rejects.toThrow(/K/);
    await expect(
      resolveHeaders([{ key: "Authorization", value: "", valueFrom: "K" }], from({ OTHER: "秘密" })),
    ).rejects.not.toThrow(/秘密/);
  });
});

describe("直書きの検出", () => {
  it("認証ヘッダに値が直書きされていれば名前を挙げる", () => {
    expect(literalSecretHeaders([{ key: "Authorization", value: "Bearer abc" }])).toEqual(["Authorization"]);
  });

  it("valueFrom なら挙げない", () => {
    expect(literalSecretHeaders([{ key: "Authorization", value: "", valueFrom: "K" }])).toEqual([]);
  });

  it("秘匿でないヘッダは挙げない", () => {
    expect(literalSecretHeaders([{ key: "Accept", value: "application/json" }])).toEqual([]);
  });

  it("大文字小文字を問わない", () => {
    expect(literalSecretHeaders([{ key: "x-api-key", value: "k" }, { key: "X-API-Key", value: "k" }]))
      .toEqual(["x-api-key", "X-API-Key"]);
  });

  it("値が空なら挙げない（画面から返ってきた伏せ字を誤検出しない）", () => {
    expect(literalSecretHeaders([{ key: "Authorization", value: "" }])).toEqual([]);
  });
});

describe("作業空間ごとの鍵", () => {
  it("単体インストールは前置きしない（手元の .env がそのまま通る）", async () => {
    process.env.PLAIN_KEY = "v1";
    const lookup = await runWithTenant(LOCAL_TENANT, () => secretLookup());
    expect(await lookup("PLAIN_KEY")).toBe("v1");
    delete process.env.PLAIN_KEY;
  });

  it("作業空間が分かれていれば前置きされ、素の名前では引けない", async () => {
    process.env.PLAIN_KEY = "よその値";
    process.env["FDEMOC_TENANT_acme__PLAIN_KEY"] = "acme の値";
    const lookup = await runWithTenant("acme", () => secretLookup());
    expect(await lookup("PLAIN_KEY")).toBe("acme の値");
    delete process.env.PLAIN_KEY;
    delete process.env["FDEMOC_TENANT_acme__PLAIN_KEY"];
  });

  it("別の作業空間の鍵は、名前を合わせても読めない", async () => {
    // defs は利用者が画面から編集できるので、valueFrom の名前は自由に選べる。
    // 前置きが無いと、よその鍵を名指しで読み出せてしまう。
    process.env["FDEMOC_TENANT_other__SECRET"] = "よその鍵";
    const lookup = await runWithTenant("acme", () => secretLookup());
    expect(await lookup("SECRET")).toBeUndefined();
    expect(await lookup("FDEMOC_TENANT_other__SECRET")).toBeUndefined();
    delete process.env["FDEMOC_TENANT_other__SECRET"];
  });
});
