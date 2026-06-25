import { describe, it, expect } from "vitest";
import { computePayment } from "@/lib/rules/payment";

describe("computePayment（被害程度→支援金）", () => {
  it("全壊は基礎+加算で300万", () => {
    expect(computePayment("全壊")).toEqual({ category: "基礎+加算", amount: 3_000_000 });
  });
  it("大規模半壊は250万", () => {
    expect(computePayment("大規模半壊").amount).toBe(2_500_000);
  });
  it("中規模半壊は加算で100万", () => {
    expect(computePayment("中規模半壊")).toEqual({ category: "加算", amount: 1_000_000 });
  });
  it("半壊以下は対象外（0円）", () => {
    for (const lv of ["半壊", "準半壊", "一部損壊"]) {
      expect(computePayment(lv).amount).toBe(0);
    }
  });
  it("未定義・未設定は対象外", () => {
    expect(computePayment(undefined).category).toBe("対象外");
    expect(computePayment("不明").amount).toBe(0);
  });
});
