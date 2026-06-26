import { describe, it, expect } from "vitest";
import { evaluateRule } from "@/lib/rules/evaluate";
import { ruleDef } from "@/lib/ontology/schema";
import paymentJson from "@/defs/rules/payment.json";

// ルールは defs から読み、エンジン（evaluateRule）は汎用。直書きの金額表はコードに無い。
const rule = ruleDef.parse(paymentJson);

describe("evaluateRule × payment ルール（被害程度→支援金）", () => {
  it("全壊は基礎+加算で300万", () => {
    expect(evaluateRule(rule, "全壊")).toEqual({ payment_category: "基礎+加算", amount: 3000000 });
  });
  it("大規模半壊は250万", () => {
    expect(evaluateRule(rule, "大規模半壊").amount).toBe(2500000);
  });
  it("中規模半壊は加算で100万", () => {
    expect(evaluateRule(rule, "中規模半壊")).toEqual({ payment_category: "加算", amount: 1000000 });
  });
  it("半壊以下は対象外（0円）", () => {
    for (const lv of ["半壊", "準半壊", "一部損壊"]) {
      expect(evaluateRule(rule, lv).amount).toBe(0);
    }
  });
  it("未定義・未設定は default（対象外）", () => {
    expect(evaluateRule(rule, undefined).payment_category).toBe("対象外");
    expect(evaluateRule(rule, "不明").amount).toBe(0);
  });
});
