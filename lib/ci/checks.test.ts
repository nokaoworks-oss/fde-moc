import { describe, it, expect } from "vitest";
import { loadRegistry } from "@/lib/defs/loader";
import { validateRegistry } from "@/lib/ci/checks";

// CI のデプロイゲート: defs の参照整合性が健全か（store不要なので CI で実行可能）。
describe("CI: defs の検証", () => {
  it("参照整合性に問題がない", async () => {
    const reg = await loadRegistry();
    expect(validateRegistry(reg)).toEqual([]);
  });

  it("帳票の壊れた via チェーンを検出する", async () => {
    // seed に依存せず自己完結で検証（まっさらな基盤でも成立する）
    const reg = await loadRegistry();
    const broken = {
      ...reg,
      objects: [
        {
          type: "t",
          label: "T",
          attributes: [
            { name: "x", label: "X", type: "string" as const, origin: "seed" as const },
          ],
          links: [],
        },
      ],
      documents: [
        {
          id: "bad_doc",
          label: "壊れた帳票",
          object: "t",
          when: [],
          fields: [{ label: "x", via: ["nope"], attribute: "x" }],
        },
      ],
    };
    expect(validateRegistry(broken).some((m) => m.includes("bad_doc"))).toBe(true);
  });
});
