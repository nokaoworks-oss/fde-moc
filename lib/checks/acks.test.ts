import { describe, it, expect } from "vitest";
import { watchedAttributes, fingerprintOf } from "./acks";
import type { CheckDef } from "@/lib/ontology/schema";

/**
 * 「確認済み」が失効する条件。
 *
 * ここが緩むと、確認済みが **あとから入った誤りを隠す蓋** になる。
 * 一度確認すれば以後どんな値でも黙る、という状態が一番まずい。
 */

const def: CheckDef = {
  id: "c1",
  label: "借方科目が貸方残高",
  object: "acct_account",
  when: [
    { attribute: "dc", op: "eq", value: "借方" },
    { attribute: "balance", op: "lt", value: "0" },
  ],
  severity: "warn",
  message: "確認してください",
};

describe("watchedAttributes", () => {
  it("条件が見ている属性を並べる（順序は安定させる）", () => {
    expect(watchedAttributes(def.when)).toEqual(["balance", "dc"]);
  });

  it("属性どうしの比較なら、比較先も見ている属性に含める", () => {
    expect(
      watchedAttributes([
        { attribute: "debit", op: "gt", value: "", valueAttribute: "credit" },
      ]),
    ).toEqual(["credit", "debit"]);
  });
});

describe("fingerprintOf", () => {
  const base = { dc: "借方", balance: "-800", name: "立替金" };

  it("同じ値なら同じ印（確認済みのまま）", () => {
    expect(fingerprintOf(def, base)).toBe(fingerprintOf(def, { ...base }));
  });

  it("ルールが見ている値が変われば別の印（確認は失効する）", () => {
    expect(fingerprintOf(def, { ...base, balance: "-900" })).not.toBe(fingerprintOf(def, base));
  });

  it("ルールが見ていない値は印に影響しない（無関係な更新で警告を蒸し返さない）", () => {
    expect(fingerprintOf(def, { ...base, name: "立替金（旧）" })).toBe(fingerprintOf(def, base));
  });

  it("値が消えた場合も別の印になる", () => {
    expect(fingerprintOf(def, { dc: "借方", name: "立替金" })).not.toBe(fingerprintOf(def, base));
  });
});
