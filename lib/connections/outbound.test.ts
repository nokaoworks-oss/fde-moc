import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchExternal } from "@/lib/connections/outbound";
import { redactRegistry } from "@/lib/connections/redact";
import type { OntologyRegistry } from "@/lib/ontology/schema";
import { headersOf } from "./test-helpers";

/**
 * 外向きの関門。宛先が内部なら繋がないこと、転送先も確かめ直すことを押さえる。
 * IP をそのまま書くので名前解決は走らない（テストがネットワークに依存しない）。
 */
describe("fetchExternal", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const stub = (res: Response) => {
    const spy = vi.fn(async () => res.clone());
    vi.stubGlobal("fetch", spy);
    return spy;
  };

  it("内部のアドレスには繋がない", async () => {
    const spy = stub(new Response("[]"));
    for (const url of [
      "http://127.0.0.1:3000/x",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.5/x",
      "http://192.168.1.1/x",
      "http://172.20.0.1/x",
      "http://[::1]/x",
      "http://0.0.0.0/x",
    ]) {
      await expect(fetchExternal(url)).rejects.toThrow(/内部のアドレス/);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("http/https 以外は断る", async () => {
    stub(new Response("[]"));
    await expect(fetchExternal("file:///etc/passwd")).rejects.toThrow(/http/);
  });

  it("外部のアドレスは通す", async () => {
    const spy = stub(new Response("[]"));
    await fetchExternal("https://1.1.1.1/x");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("転送先が内部なら、そこで止める", async () => {
    stub(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    await expect(fetchExternal("https://1.1.1.1/x")).rejects.toThrow(/内部のアドレス/);
  });

  it("許可したホスト名は内部でも通す（社内システム向けの逃げ道）", async () => {
    vi.stubEnv("FDEMOC_OUTBOUND_ALLOW", "erp.internal");
    const spy = stub(new Response("[]"));
    await fetchExternal("http://erp.internal/rows");
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("redactRegistry", () => {
  it("接続の認証ヘッダの値を落とし、名前は残す", () => {
    const reg = {
      objects: [],
      pipelines: [],
      dashboards: [],
      connections: [
        {
          id: "c1",
          label: "c",
          dataset: "d",
          schedule: "manual",
          transaction: "snapshot",
          source: {
            kind: "rest",
            url: "https://example.com/a",
            method: "GET",
            rowsPath: "",
            fields: [],
            headers: [{ key: "Authorization", value: "Bearer secret" }],
          },
          outbound: {
            url: "https://example.com/b",
            method: "POST",
            onDatasetUpdate: false,
            headers: [{ key: "X-Key", value: "secret" }],
          },
        },
      ],
    } as unknown as OntologyRegistry;
    const out = redactRegistry(reg);
    expect(headersOf(out.connections[0].source)).toEqual([{ key: "Authorization", value: "" }]);
    expect(headersOf(out.connections[0].outbound)).toEqual([{ key: "X-Key", value: "" }]);
    expect(JSON.stringify(out)).not.toContain("secret");
  });
});
