import { describe, it, expect } from "vitest";
import { isPublishable, whyNotPublishable, groupRisk, danglingPublications } from "./view";

describe("公開してよいウィジェット", () => {
  it("行をそのまま出すものは公開しない", () => {
    expect(isPublishable("table")).toBe(false);
    expect(isPublishable("form")).toBe(false);
    expect(whyNotPublishable("table")).toContain("行をそのまま出す");
  });

  it("集計は公開する", () => {
    for (const v of ["stat", "bar", "pie", "line", "donut", "stacked"] as const)
      expect(isPublishable(v)).toBe(true);
    expect(whyNotPublishable("bar")).toBeNull();
  });
});

describe("まとまりの危うさ（判定ではなく材料）", () => {
  it("まとまりの数・最小件数・1 件のまとまりの数を返す", () => {
    expect(
      groupRisk([
        { key: "全壊", count: 12 },
        { key: "大規模半壊", count: 1 },
        { key: "半壊", count: 1 },
      ]),
    ).toEqual({ groups: 3, smallest: 1, singletons: 2 });
  });

  it("空なら null（出すものが無い）", () => {
    expect(groupRisk([])).toBeNull();
  });

  it("0 件のまとまりも 1 件以下として数える", () => {
    expect(groupRisk([{ key: "a", count: 0 }])?.singletons).toBe(1);
  });
});

describe("danglingPublications", () => {
  it("公開しているアプリが消えていたら挙げる", () => {
    const got = danglingPublications(
      [
        { key: "k1", dashboardId: "d_生きている" },
        { key: "k2", dashboardId: "d_消えた" },
      ],
      ["d_生きている"],
    );
    expect(got).toEqual(["d_消えた"]);
  });

  it("全部生きていれば何も挙げない", () => {
    expect(danglingPublications([{ key: "k1", dashboardId: "d_a" }], ["d_a", "d_b"])).toEqual([]);
  });

  it("何も公開していなければ何も挙げない", () => {
    expect(danglingPublications([], [])).toEqual([]);
  });
});
