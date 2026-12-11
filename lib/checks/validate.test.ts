import { describe, it, expect } from "vitest";
import { validateCheck } from "@/lib/checks/validate";
import type { CheckDef, ObjectDef } from "@/lib/ontology/schema";

const objects = [
  {
    type: "house",
    label: "住まい",
    attributes: [
      { name: "rent", label: "家賃", type: "number" },
      { name: "cap", label: "上限", type: "number" },
    ],
    links: [{ name: "tenant", label: "名義人", to: "person", cardinality: "one" }],
  },
  { type: "person", label: "人", attributes: [{ name: "consent", label: "同意", type: "string" }], links: [] },
] as unknown as ObjectDef[];

const def = (when: CheckDef["when"], object = "house"): CheckDef =>
  ({ id: "c1", label: "テスト", object, when, severity: "warn", message: "m" }) as CheckDef;

describe("validateCheck", () => {
  it("実在する属性だけなら問題なし", () => {
    expect(validateCheck(def([{ attribute: "rent", op: "gt", value: "0" }]), objects)).toEqual([]);
  });

  it("valueAttribute での属性どうしの比較も通す", () => {
    expect(
      validateCheck(def([{ attribute: "rent", op: "gt", value: "", valueAttribute: "cap" }]), objects),
    ).toEqual([]);
  });

  it("綴り違いの属性を見逃さない（黙って0件にしない）", () => {
    const out = validateCheck(def([{ attribute: "rentt", op: "gt", value: "0" }]), objects);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("rentt");
  });

  it("比較先の属性も検証する", () => {
    const out = validateCheck(
      def([{ attribute: "rent", op: "gt", value: "", valueAttribute: "capp" }]),
      objects,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("比較先の属性");
  });

  it("リンク越しの指定は、型をまたげないと説明して断る", () => {
    const out = validateCheck(def([{ attribute: "tenant.consent", op: "eq", value: "済" }]), objects);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("型をまたぐ");
  });

  it("未知の型は 1 件だけ返す（属性は数えない）", () => {
    const out = validateCheck(def([{ attribute: "whatever", op: "eq", value: "x" }], "ghost"), objects);
    expect(out).toEqual(["check c1: 未知の object ghost"]);
  });

  it("条件が複数あれば、それぞれ挙げる", () => {
    const out = validateCheck(
      def([
        { attribute: "rentt", op: "gt", value: "0" },
        { attribute: "capp", op: "lt", value: "9" },
      ]),
      objects,
    );
    expect(out).toHaveLength(2);
  });
});
