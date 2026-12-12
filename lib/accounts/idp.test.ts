import { describe, it, expect } from "vitest";
import { idpManagedGroupIds, matchIdpGroups, mergeMemberships } from "./idp";
import type { Group } from "./scope";

const g = (id: string, label: string, idpKeys?: string[]): Group => ({ id, label, idpKeys });

const GROUPS: Group[] = [
  g("gr_zeimu", "税務課 資産税係", ["市役所-税務課", "11111111-2222-3333-4444-555555555555"]),
  g("gr_hoken", "健康推進課", ["市役所-健康推進課"]),
  g("gr_ouen", "応援職員", []),
];

describe("matchIdpGroups", () => {
  it("IdP のグループ名を所属に読み替える", () => {
    expect(matchIdpGroups(["市役所-税務課"], GROUPS).groupIds).toEqual(["gr_zeimu"]);
  });

  it("同じ所属に複数の呼ばれ方を書ける（Entra は id、Google は表示名）", () => {
    expect(
      matchIdpGroups(["11111111-2222-3333-4444-555555555555"], GROUPS).groupIds,
    ).toEqual(["gr_zeimu"]);
  });

  it("前後の空白と大文字小文字は吸収する（IdP ごとに揺れる）", () => {
    expect(matchIdpGroups(["  11111111-2222-3333-4444-555555555555  ".toUpperCase()], GROUPS)
      .groupIds).toEqual(["gr_zeimu"]);
  });

  it("対応していない値は挙げるだけ。所属を勝手に作らない", () => {
    const r = matchIdpGroups(["市役所-税務課", "市役所-議会事務局"], GROUPS);
    expect(r.groupIds).toEqual(["gr_zeimu"]);
    expect(r.unmatched).toEqual(["市役所-議会事務局"]);
  });

  it("同じ未対応の値を何度も挙げない", () => {
    expect(matchIdpGroups(["x", "x"], GROUPS).unmatched).toEqual(["x"]);
  });

  it("空文字は未対応として挙げない（IdP が空の属性を送ることがある）", () => {
    expect(matchIdpGroups(["", "  "], GROUPS).unmatched).toEqual([]);
  });

  it("どれにも当たらなければ所属はゼロ（既定は何も無い）", () => {
    expect(matchIdpGroups(["知らない部署"], GROUPS).groupIds).toEqual([]);
  });
});

describe("idpManagedGroupIds", () => {
  it("IdP の呼ばれ方を書いてある所属だけを任せる", () => {
    expect(idpManagedGroupIds(GROUPS)).toEqual(["gr_zeimu", "gr_hoken"]);
  });

  it("空配列は「任せていない」（手で付ける所属）", () => {
    expect(idpManagedGroupIds([g("a", "A", [])])).toEqual([]);
    expect(idpManagedGroupIds([g("a", "A")])).toEqual([]);
  });
});

describe("mergeMemberships", () => {
  const managed = idpManagedGroupIds(GROUPS);

  it("IdP に任せた所属は貼り替える", () => {
    expect(
      mergeMemberships({ current: ["gr_zeimu"], fromIdp: ["gr_hoken"], managed }),
    ).toEqual(["gr_hoken"]);
  });

  it("手で付けた所属は残す（応援職員が次のログインで消えない）", () => {
    expect(
      mergeMemberships({ current: ["gr_zeimu", "gr_ouen"], fromIdp: ["gr_hoken"], managed }),
    ).toEqual(["gr_ouen", "gr_hoken"]);
  });

  it("IdP 側が空になったら、任せた所属は外れる（異動・退職が効く）", () => {
    expect(
      mergeMemberships({ current: ["gr_zeimu", "gr_ouen"], fromIdp: [], managed }),
    ).toEqual(["gr_ouen"]);
  });

  it("重複しない", () => {
    expect(
      mergeMemberships({ current: ["gr_ouen"], fromIdp: ["gr_ouen", "gr_zeimu"], managed }),
    ).toEqual(["gr_ouen", "gr_zeimu"]);
  });
});
