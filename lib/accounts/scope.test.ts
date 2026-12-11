import { describe, it, expect } from "vitest";
import {
  effectiveAccess,
  canOpen,
  canReadObject,
  canOpenDashboard,
  danglingScopeRefs,
  unassignedObjects,
  isGrantable,
  dashboardLeaks,
  type Grant,
  type Scope,
} from "./scope";

/**
 * 認可の判断。**通してはいけないものを通さないこと** を先に確かめる。
 * 場面は被災者支援の実際の配り方（docs/agents/accounts.md）に合わせてある。
 */

const SCOPES: Scope[] = [
  {
    id: "sc_mimamori",
    label: "見守り・相談支援",
    objects: ["dv_support", "dv_victim_shared"],
    dashboards: ["dv_health_followup"],
  },
  {
    id: "sc_kenkou",
    label: "健康調査",
    objects: ["dv_assessment", "dv_victim_shared"],
    dashboards: [],
  },
  {
    id: "sc_risai",
    label: "罹災証明",
    objects: ["dv_certificate"],
    dashboards: ["dv_certificate_progress"],
  },
];

const grant = (
  kind: "group" | "user",
  id: string,
  capabilities: Grant["capabilities"],
  scopes: string[],
): Grant => ({ subject: { kind, id }, capabilities, scopes });

const base = { userId: "u1", groupIds: [] as string[], grants: [] as Grant[], scopes: SCOPES };

describe("effectiveAccess", () => {
  it("付与が無ければ何も開けない（既定は通さない側）", () => {
    const a = effectiveAccess({ ...base, role: "member" });
    expect(a.capabilities).toEqual([]);
    expect(a.objects).toEqual([]);
    expect(a.dashboards).toEqual([]);
  });

  it("管理者は素通し（権限で縛っても自分で外せるので、縛ったふりをしない）", () => {
    const a = effectiveAccess({ ...base, role: "admin" });
    expect(a.objects).toBe("all");
    expect(a.dashboards).toBe("all");
    expect(canReadObject(a, "なんでも")).toBe(true);
  });

  it("所属に配った業務が、その所属の人に効く", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      groupIds: ["g_mimamori"],
      grants: [grant("group", "g_mimamori", ["ontology:read"], ["sc_mimamori"])],
    });
    expect(canReadObject(a, "dv_support")).toBe(true);
    expect(canReadObject(a, "dv_victim_shared")).toBe(true);
    // 健康調査は配っていない（委託先に病歴は渡さない）
    expect(canReadObject(a, "dv_assessment")).toBe(false);
    expect(canOpenDashboard(a, "dv_health_followup")).toBe(true);
    expect(canOpenDashboard(a, "dv_certificate_progress")).toBe(false);
  });

  it("属していない所属の付与は効かない", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      groupIds: ["g_mimamori"],
      grants: [grant("group", "g_kenkou", ["ontology:read"], ["sc_kenkou"])],
    });
    expect(canReadObject(a, "dv_assessment")).toBe(false);
    expect(a.capabilities).toEqual([]);
  });

  it("個人への付与も効く（例外的に 1 人だけ足せる）", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      userId: "u1",
      grants: [grant("user", "u1", ["analysis"], ["sc_risai"])],
    });
    expect(canOpen(a, "analysis")).toBe(true);
    expect(canReadObject(a, "dv_certificate")).toBe(true);
  });

  it("別人への個人付与は効かない", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      userId: "u1",
      grants: [grant("user", "u2", ["analysis"], ["sc_risai"])],
    });
    expect(canOpen(a, "analysis")).toBe(false);
  });

  it("所属ぶんと個人ぶんは足し算になる", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      userId: "u1",
      groupIds: ["g_mimamori"],
      grants: [
        grant("group", "g_mimamori", ["ontology:read"], ["sc_mimamori"]),
        grant("user", "u1", ["issues"], ["sc_risai"]),
      ],
    });
    expect([...a.capabilities].sort()).toEqual(["issues", "ontology:read"]);
    expect([...a.objects].sort()).toEqual(["dv_certificate", "dv_support", "dv_victim_shared"]);
  });

  it("複数の所属に属していれば、その全部が足される（重複は 1 つ）", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      groupIds: ["g_mimamori", "g_kenkou"],
      grants: [
        grant("group", "g_mimamori", ["ontology:read"], ["sc_mimamori"]),
        grant("group", "g_kenkou", ["ontology:read"], ["sc_kenkou"]),
      ],
    });
    expect(a.capabilities).toEqual(["ontology:read"]);
    // dv_victim_shared は両方の業務にあるが 1 つだけ
    expect([...a.objects].sort()).toEqual(["dv_assessment", "dv_support", "dv_victim_shared"]);
  });

  it("admin:members は付与では配れない（配られた側が自分に何でも配れてしまう）", () => {
    expect(isGrantable("admin:members")).toBe(false);
    const a = effectiveAccess({
      ...base,
      role: "member",
      groupIds: ["g_x"],
      grants: [grant("group", "g_x", ["admin:members", "ontology:read"], [])],
    });
    expect(a.capabilities).toEqual(["ontology:read"]);
  });

  it("消えた業務を指す付与は、その業務ぶんだけ無かったことにする", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      groupIds: ["g_x"],
      grants: [grant("group", "g_x", ["ontology:read"], ["sc_消えた", "sc_risai"])],
    });
    expect(a.objects).toEqual(["dv_certificate"]);
  });

  it("認証運用でない（userId が無い）ときに、個人付与が誰にでも当たらない", () => {
    const a = effectiveAccess({
      ...base,
      role: "member",
      userId: null,
      grants: [grant("user", "", ["ops"], ["sc_risai"])],
    });
    expect(a.capabilities).toEqual([]);
  });
});

describe("定義の取りこぼしを挙げる", () => {
  it("消えた型・業務アプリを指している業務を挙げる", () => {
    const d = danglingScopeRefs(SCOPES, ["dv_support", "dv_assessment", "dv_certificate"], []);
    expect(d).toContainEqual({ scope: "sc_mimamori", kind: "object", ref: "dv_victim_shared" });
    expect(d).toContainEqual({
      scope: "sc_risai",
      kind: "dashboard",
      ref: "dv_certificate_progress",
    });
  });

  it("どの業務にも入っていない型を挙げる（入れ忘れは誰にも見えない）", () => {
    expect(unassignedObjects(SCOPES, ["dv_support", "dv_donation", "dv_housing"])).toEqual([
      "dv_donation",
      "dv_housing",
    ]);
  });

  it("全部どこかに入っていれば空", () => {
    expect(unassignedObjects(SCOPES, ["dv_support", "dv_assessment"])).toEqual([]);
  });
});

describe("業務アプリ越しに漏れる型を挙げる", () => {
  it("業務に入っていない型の行をアプリが出すなら挙げる", () => {
    const map = new Map([["dv_health_followup", ["dv_support", "dv_assessment"]]]);
    const leaks = dashboardLeaks(SCOPES, map);
    expect(leaks).toEqual([
      { scope: "sc_mimamori", dashboard: "dv_health_followup", objects: ["dv_assessment"] },
    ]);
  });

  it("アプリが読む型が全部その業務に入っていれば挙げない", () => {
    const map = new Map([["dv_health_followup", ["dv_support"]]]);
    expect(dashboardLeaks(SCOPES, map)).toEqual([]);
  });
});
