import { describe, it, expect } from "vitest";
import { connectionDef, connectionDirection } from "./schema";

const base = { id: "c1", label: "テスト", dataset: "ds", schedule: "manual", transaction: "snapshot" };
const source = { kind: "rest" as const, url: "https://a.example/x", method: "GET" as const, headers: [], rowsPath: "", fields: [] };
const outbound = { kind: "rest" as const, url: "https://b.example/x", method: "POST" as const, headers: [], onDatasetUpdate: false };

describe("接続の向き", () => {
  it("受信だけ・送信だけ・双方向のどれでも保存できる", () => {
    expect(connectionDef.safeParse({ ...base, source }).success).toBe(true);
    expect(connectionDef.safeParse({ ...base, outbound }).success).toBe(true);
    expect(connectionDef.safeParse({ ...base, source, outbound }).success).toBe(true);
  });

  it("どちらも無い接続は弾く（何もしないのに一覧に並ぶのを防ぐ）", () => {
    expect(connectionDef.safeParse(base).success).toBe(false);
  });

  it("向きの判定", () => {
    expect(connectionDirection({ source })).toBe("in");
    expect(connectionDirection({ outbound })).toBe("out");
    expect(connectionDirection({ source, outbound })).toBe("both");
  });
});
