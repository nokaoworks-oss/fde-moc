import { describe, it, expect } from "vitest";
import {
  normalize,
  parentOf,
  baseName,
  nameProblem,
  renamedTo,
  movedTo,
  isWithin,
  repathProblem,
  repathMap,
} from "./path";

/**
 * フォルダのパス操作。
 *
 * データセットとリポジトリが同じ規則で動くことがここの役目。
 * 片方だけ配下を連れて行かない、片方だけ自分の中へ入れられる、といった
 * ずれ方をすると、利用者は「同じ操作なのに結果が違う」ところで必ず混乱する。
 */

describe("normalize", () => {
  it("前後の空白・連続スラッシュ・前後スラッシュを畳む", () => {
    expect(normalize(" /a// b /c/ ")).toBe("a/b/c");
    expect(normalize("")).toBe("");
    expect(normalize("///")).toBe("");
  });
});

describe("parentOf / baseName", () => {
  it("最上位の親は空", () => {
    expect(parentOf("営業部")).toBe("");
    expect(baseName("営業部")).toBe("営業部");
  });

  it("入れ子は分けて取れる", () => {
    expect(parentOf("work/営業部/2026")).toBe("work/営業部");
    expect(baseName("work/営業部/2026")).toBe("2026");
  });
});

describe("nameProblem", () => {
  it("空の名前を断る", () => {
    expect(nameProblem("  ")).toContain("名前を入力");
  });

  it("エクスプローラーが禁じる文字を断る", () => {
    for (const bad of ["a/b", "a\\b", "a:b", "a*b", "a?b", 'a"b', "a<b", "a>b", "a|b"])
      expect(nameProblem(bad)).toContain("名前に使えません");
  });

  it("ふつうの名前は通る", () => {
    expect(nameProblem("営業部 2026年度")).toBeNull();
  });
});

describe("renamedTo / movedTo", () => {
  it("名前の変更は親を変えない", () => {
    expect(renamedTo("work/営業部", "営業")).toBe("work/営業");
    expect(renamedTo("営業部", "営業")).toBe("営業");
  });

  it("移動は名前を変えない", () => {
    expect(movedTo("work/営業部", "2026")).toBe("2026/営業部");
    expect(movedTo("work/営業部", "")).toBe("営業部"); // 最上位へ
  });
});

describe("isWithin", () => {
  it("自分自身と配下を含む", () => {
    expect(isWithin("work", "work")).toBe(true);
    expect(isWithin("work/営業部", "work")).toBe(true);
  });

  it("名前の前方一致では中に入っていない", () => {
    expect(isWithin("workshop", "work")).toBe(false);
  });

  it("最上位（空）は「中」とみなさない", () => {
    expect(isWithin("work", "")).toBe(false);
  });
});

describe("repathProblem", () => {
  const existing = ["work", "work/営業部", "総務"];

  it("問題なければ null", () => {
    expect(repathProblem("work/営業部", "総務/営業部", existing)).toBeNull();
  });

  it("自分の中へは移動できない", () => {
    expect(repathProblem("work", "work/営業部/work", existing)).toContain(
      "自分の中へは移動できません",
    );
  });

  it("同じ名前が既にあれば断る", () => {
    expect(repathProblem("総務", "work/営業部", existing)).toContain("既にあります");
  });

  it("変化が無ければ断らない（呼び出し側が何もしない）", () => {
    expect(repathProblem("work", "work", existing)).toBeNull();
  });

  it("使えない名前は断る", () => {
    expect(repathProblem("work", "a/b:c", existing)).toContain("名前に使えません");
  });
});

describe("repathMap", () => {
  const paths = ["work", "work/営業部", "work/営業部/2026", "workshop", "総務"];

  it("自分と配下だけを付け替える", () => {
    const m = repathMap(paths, "work", "業務");
    expect(Object.fromEntries(m)).toEqual({
      work: "業務",
      "work/営業部": "業務/営業部",
      "work/営業部/2026": "業務/営業部/2026",
    });
  });

  it("名前が前方一致しているだけのものは巻き込まない", () => {
    expect(repathMap(paths, "work", "業務").has("workshop")).toBe(false);
  });

  it("入れ子の移動でも配下を連れて行く", () => {
    const m = repathMap(paths, "work/営業部", "総務/営業部");
    expect(m.get("work/営業部/2026")).toBe("総務/営業部/2026");
  });

  it("変化が無ければ空", () => {
    expect(repathMap(paths, "work", "work").size).toBe(0);
  });
});
