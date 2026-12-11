import { describe, it, expect } from "vitest";
import { redactRegistry } from "./redact";
import type { OntologyRegistry } from "@/lib/ontology/schema";
import { restSource } from "./test-helpers";

const reg = (headers: { key: string; value: string; valueFrom?: string }[]): OntologyRegistry =>
  ({
    objects: [],
    links: [],
    rules: [],
    pipelines: [],
    connections: [
      {
        id: "c1",
        label: "テスト",
        dataset: "ds_x",
        mode: "snapshot",
        source: { kind: "rest", url: "https://example.com", method: "GET", headers, rowsPath: "", fields: [] },
      },
    ],
  }) as unknown as OntologyRegistry;

describe("クライアントへ返す前の伏せ字", () => {
  it("直書きの値は落とす", () => {
    const out = redactRegistry(reg([{ key: "Authorization", value: "Bearer 秘密" }]));
    expect(JSON.stringify(out)).not.toContain("秘密");
    expect(restSource(out.connections[0]).headers[0]).toEqual({ key: "Authorization", value: "" });
  });

  it("環境変数の名前は残す（落とすと保存し直したとき外部化が消える）", () => {
    const out = redactRegistry(reg([{ key: "Authorization", value: "", valueFrom: "MY_KEY" }]));
    expect(restSource(out.connections[0]).headers[0]).toEqual({
      key: "Authorization",
      value: "",
      valueFrom: "MY_KEY",
    });
  });
});

describe("伏せ忘れないこと", () => {
  it("種別が欠けていても伏せる（分からないものは伏せる側へ倒す）", () => {
    const noKind = {
      connections: [
        {
          id: "c1",
          label: "種別なし",
          dataset: "ds_x",
          source: { url: "https://example.com", headers: [{ key: "Authorization", value: "秘密" }] },
          outbound: { url: "https://example.com", headers: [{ key: "X-Key", value: "秘密2" }] },
        },
      ],
    } as unknown as OntologyRegistry;
    const out = redactRegistry(noKind);
    expect(JSON.stringify(out)).not.toContain("秘密");
  });

  it("ファイル連携はそのまま通す（落とすヘッダが無い）", () => {
    const file = {
      connections: [
        { id: "c2", label: "ファイル", dataset: "ds_y", source: { kind: "file", dir: "in" } },
      ],
    } as unknown as OntologyRegistry;
    expect(redactRegistry(file).connections[0].source).toEqual({ kind: "file", dir: "in" });
  });
});
