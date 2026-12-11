import { describe, it, expect } from "vitest";
import { relationGraph, type RelObject } from "./relations";

const link = (name: string, to: string, cardinality: "one" | "many" = "one") => ({
  name,
  label: name,
  to,
  cardinality,
});

const obj = (type: string, links: RelObject["links"] = []): RelObject => ({
  type,
  label: type.toUpperCase(),
  links,
});

describe("relationGraph", () => {
  it("型が無ければ null", () => {
    expect(relationGraph([], "a")).toBeNull();
  });

  it("選択が無い・見つからないときは先頭の型を選ぶ", () => {
    const objects = [obj("a"), obj("b")];
    expect(relationGraph(objects, undefined)?.selected.type).toBe("a");
    expect(relationGraph(objects, "zzz")?.selected.type).toBe("a");
  });

  it("つながりが無ければ自分 1 枚だけ", () => {
    const g = relationGraph([obj("a"), obj("b")], "a");
    expect(g?.nodes).toEqual([{ id: "obj:a", depth: 1, label: "A" }]);
    expect(g?.edges).toEqual([]);
  });

  it("自分が参照する型は右（depth 2）、矢印は 自分 → 相手", () => {
    const g = relationGraph([obj("a", [link("l1", "b")]), obj("b")], "a");
    expect(g?.nodes.find((n) => n.id === "obj:b")?.depth).toBe(2);
    expect(g?.edges).toEqual([
      { id: "out:l1", from: "obj:a", to: "obj:b", label: "l1" },
    ]);
  });

  it("自分を参照している型は左（depth 0）、矢印は 相手 → 自分", () => {
    const g = relationGraph([obj("a"), obj("b", [link("l1", "a")])], "a");
    expect(g?.nodes.find((n) => n.id === "obj:b")?.depth).toBe(0);
    expect(g?.edges).toEqual([
      { id: "in:b:l1", from: "obj:b", to: "obj:a", label: "l1" },
    ]);
  });

  it("両方向あるときは札を 2 枚に割らず、右に 1 枚だけ置く", () => {
    const g = relationGraph([obj("a", [link("fwd", "b")]), obj("b", [link("rev", "a")])], "a");
    expect(g?.nodes.filter((n) => n.id === "obj:b")).toHaveLength(1);
    expect(g?.nodes.find((n) => n.id === "obj:b")?.depth).toBe(2);
    expect(g?.edges.map((e) => e.id).sort()).toEqual(["in:b:rev", "out:fwd"]);
  });

  it("自分自身へのリンクは札を増やさず輪にする", () => {
    const g = relationGraph([obj("a", [link("parent", "a")])], "a");
    expect(g?.nodes).toHaveLength(1);
    expect(g?.edges).toEqual([
      { id: "self:parent", from: "obj:a", to: "obj:a", label: "parent" },
    ]);
  });

  it("定義に無い型を指しているリンクは描かない（消えた型の残骸）", () => {
    const g = relationGraph([obj("a", [link("gone", "ghost")])], "a");
    expect(g?.nodes).toHaveLength(1);
    expect(g?.edges).toEqual([]);
  });

  it("複数を指すリンクはラベルに出す", () => {
    const g = relationGraph([obj("a", [link("lines", "b", "many")]), obj("b")], "a");
    expect(g?.edges[0].label).toBe("lines（複数）");
  });

  it("同じ相手への複数のリンクで札が重複しない", () => {
    const g = relationGraph([obj("a", [link("x", "b"), link("y", "b")]), obj("b")], "a");
    expect(g?.nodes.filter((n) => n.id === "obj:b")).toHaveLength(1);
    expect(g?.edges).toHaveLength(2);
  });
});
