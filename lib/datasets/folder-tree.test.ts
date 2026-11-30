import { describe, it, expect } from "vitest";
import { buildFolderTree, countItems, flattenDatasets } from "./folder-tree";

/**
 * フォルダツリーの組み立て。
 *
 * ここが描画と違う順を返すと、Shift クリックで選ばれる範囲が見た目とずれる
 * ―― 利用者には「関係ないものまで選ばれた」としか見えない。
 */

type D = { id: string; folder?: string };
const list: D[] = [
  { id: "root1" },
  { id: "a1", folder: "a" },
  { id: "ab1", folder: "a/b" },
  { id: "c1", folder: "c" },
  { id: "root2" },
];

describe("buildFolderTree", () => {
  const tree = buildFolderTree(list, ["a", "a/b", "c", "empty"], (x, y) =>
    x.id.localeCompare(y.id),
  );

  it("空のフォルダも残す（作ったのに消えない）", () => {
    expect(tree.folders.map((f) => f.name)).toEqual(["a", "c", "empty"]);
  });

  it("入れ子にする", () => {
    const a = tree.folders.find((f) => f.name === "a")!;
    expect(a.folders.map((f) => f.path)).toEqual(["a/b"]);
    expect(a.datasets.map((d) => d.id)).toEqual(["a1"]);
  });

  it("フォルダに入っていないものは最上位に置く", () => {
    expect(tree.datasets.map((d) => d.id)).toEqual(["root1", "root2"]);
  });
});

describe("countItems", () => {
  it("配下のものを数える", () => {
    const tree = buildFolderTree(list, ["a", "a/b", "c"]);
    expect(countItems(tree)).toBe(5);
    expect(countItems(tree.folders.find((f) => f.name === "a")!)).toBe(2);
  });
});

describe("flattenDatasets", () => {
  it("フォルダを先に、同じ深さでは自分のものを後に並べる（描画と同じ順）", () => {
    const tree = buildFolderTree(list, ["a", "a/b", "c"], (x, y) =>
      x.id.localeCompare(y.id),
    );
    expect(flattenDatasets(tree).map((d) => d.id)).toEqual([
      "ab1", // a/b
      "a1", // a
      "c1", // c
      "root1", // 最上位
      "root2",
    ]);
  });
});
