import { describe, it, expect } from "vitest";
import { evaluateRule } from "@/lib/rules/evaluate";
import { ruleDef } from "@/lib/ontology/schema";

// 汎用ルールエンジンの単体テスト。ドメインに依存しない合成ルールで挙動を検証する。
const rule = ruleDef.parse({
  id: "r",
  label: "R",
  target: "t",
  via: [],
  sourceAttributes: ["s"],
  map: {
    a: { category: "X", amount: 100 },
    b: { category: "Y", amount: 0 },
  },
  default: { category: "Z", amount: 0 },
});

describe("evaluateRule（汎用エンジン）", () => {
  it("源泉値が map にあれば対応する {属性:値} を返す", () => {
    expect(evaluateRule(rule, "a")).toEqual({ category: "X", amount: 100 });
    expect(evaluateRule(rule, "b")).toEqual({ category: "Y", amount: 0 });
  });
  it("未定義・未設定は default にフォールバックする", () => {
    expect(evaluateRule(rule, undefined)).toEqual(rule.default);
    expect(evaluateRule(rule, "__未知__")).toEqual(rule.default);
  });
});
