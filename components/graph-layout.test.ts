import { describe, it, expect } from "vitest";
import { depthsOf, layoutNodes } from "./graph-parts";

describe("グラフの深さ", () => {
  it("入ってくる辺が無いノードが 0 列目、あとは親の最大 + 1", () => {
    const d = depthsOf(["a", "b", "j", "s"], [
      { from: "a", to: "j" },
      { from: "b", to: "j" },
      { from: "j", to: "s" },
    ]);
    expect(d).toEqual({ a: 0, b: 0, j: 1, s: 2 });
  });

  it("合流は深いほうに合わせる（浅い枝に引きずられない）", () => {
    const d = depthsOf(["a", "x", "y", "z"], [
      { from: "a", to: "x" },
      { from: "x", to: "y" },
      { from: "a", to: "z" },
      { from: "y", to: "z" },
    ]);
    expect(d.z).toBe(3);
  });

  it("循環があっても止まらない（壊れた定義でも描けるほうが直せる）", () => {
    const d = depthsOf(["a", "b"], [{ from: "a", to: "b" }, { from: "b", to: "a" }]);
    expect(Object.keys(d).sort()).toEqual(["a", "b"]);
  });

  it("並べ直すと、重ならず左から右へ並ぶ", () => {
    const edges = [{ from: "a", to: "j" }, { from: "b", to: "j" }];
    const depth = depthsOf(["a", "b", "j"], edges);
    const pos = layoutNodes(
      ["a", "b", "j"].map((id) => ({ id, depth: depth[id] })),
      edges,
    );
    expect(pos.a.x).toBe(pos.b.x);          // 起点は同じ列
    expect(pos.a.y).not.toBe(pos.b.y);      // 同じ場所に重ならない
    expect(pos.j.x).toBeGreaterThan(pos.a.x); // 合流は右側
  });
});

/**
 * 最初に描いたときに重ならないこと。
 *
 * 「重なっている」は人には見えない ―― 線がノードを突っ切っていても、
 * ただ線が引いてあるようにしか見えないので、誰も気づかないまま読み違える。
 * だから目視ではなく、ここで形として固定する。
 *
 * 人があとから重なる場所へ動かすのは構わない（本人が動かしたと分かる）。
 */
describe("最初に描いたとき、ノードも線も重ならない", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const W = 160;
  const H = 40;

  const boxes = (pos: Record<string, { x: number; y: number }>): Record<string, Box> =>
    Object.fromEntries(Object.entries(pos).map(([id, p]) => [id, { ...p, w: W, h: H }]));

  const overlaps = (a: Box, b: Box): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  /**
   * 辺が箱を通るか。**実際に描かれる曲線で見る** ―― 直線で判定すると、
   * 通らない線を通ると言ったり、その逆をやったりする。
   * ReactFlow の既定（bezier）は、両端から水平に伸びる制御点を持つ 3 次ベジエ。
   */
  function crosses(p1: { x: number; y: number }, p2: { x: number; y: number }, b: Box): boolean {
    const c = Math.abs(p2.x - p1.x) * 0.25; // ReactFlow の既定の曲がり具合
    const cp1 = { x: p1.x + c, y: p1.y };
    const cp2 = { x: p2.x - c, y: p2.y };
    const at = (t: number, a: number, b1: number, c1: number, d: number) => {
      const u = 1 - t;
      return u * u * u * a + 3 * u * u * t * b1 + 3 * u * t * t * c1 + t * t * t * d;
    };
    for (let t = 0; t <= 1; t += 0.005) {
      const x = at(t, p1.x, cp1.x, cp2.x, p2.x);
      const y = at(t, p1.y, cp1.y, cp2.y, p2.y);
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return true;
    }
    return false;
  }

  function check(ids: string[], edges: { from: string; to: string }[]) {
    const depth = depthsOf(ids, edges);
    const pos = layoutNodes(ids.map((id) => ({ id, depth: depth[id] })), edges);
    const bs = boxes(pos);
    const nodeHits: string[] = [];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        if (overlaps(bs[ids[i]], bs[ids[j]])) nodeHits.push(`${ids[i]}×${ids[j]}`);
    const edgeHits: string[] = [];
    for (const e of edges) {
      const a = bs[e.from];
      const b = bs[e.to];
      if (!a || !b) continue;
      const out = { x: a.x + a.w, y: a.y + a.h / 2 };
      const into = { x: b.x, y: b.y + b.h / 2 };
      for (const id of ids)
        if (id !== e.from && id !== e.to && crosses(out, into, bs[id]))
          edgeHits.push(`${e.from}→${e.to} が ${id} を通る`);
    }
    return { pos, nodeHits, edgeHits };
  }

  it("列を飛び越える線が、間の列のノードを突っ切らない", () => {
    // a は 3 列目まで飛ぶ。間の 1・2 列目には別のノードが居る
    const ids = ["a", "b", "m1", "m2", "z"];
    const edges = [
      { from: "a", to: "z" }, // 0 → 3（飛び越える）
      { from: "b", to: "m1" }, // 0 → 1
      { from: "m1", to: "m2" }, // 1 → 2
      { from: "m2", to: "z" }, // 2 → 3
    ];
    const { nodeHits, edgeHits } = check(ids, edges);
    expect(nodeHits).toEqual([]);
    expect(edgeHits).toEqual([]);
  });

  it("飛び越える線が何本あっても、互いに同じ通り道を使わない", () => {
    const ids = ["s1", "s2", "s3", "mid", "t"];
    const edges = [
      { from: "s1", to: "t" },
      { from: "s2", to: "t" },
      { from: "s3", to: "t" },
      { from: "mid", to: "t" },
      { from: "s1", to: "mid" },
    ];
    const { nodeHits, edgeHits } = check(ids, edges);
    expect(nodeHits).toEqual([]);
    expect(edgeHits).toEqual([]);
  });

  it("枝分かれして合流する形でも重ならない", () => {
    const ids = ["src", "f1", "f2", "f3", "join", "out"];
    const edges = [
      { from: "src", to: "f1" },
      { from: "src", to: "f2" },
      { from: "src", to: "f3" },
      { from: "f1", to: "join" },
      { from: "f2", to: "join" },
      { from: "f3", to: "join" },
      { from: "join", to: "out" },
      { from: "src", to: "out" }, // 0 → 3 を飛び越える
    ];
    const { nodeHits, edgeHits } = check(ids, edges);
    expect(nodeHits).toEqual([]);
    expect(edgeHits).toEqual([]);
  });

  /**
   * 形を決め打ちしたテストだけだと、通したい形だけ通してしまう。
   * 乱数で作った DAG を何本も通して、どれでも重ならないことを見る。
   * 種を固定しているので、落ちたら同じ形で再現できる。
   */
  /**
   * 乱数で作った DAG を何本も通して、状態を数字で押さえる。
   *
   * **ノード同士の重なりは 0 でなければならない**（常に守れる）。
   * 線がノードを通るほうは 0 にできない ―― 線は端から端へ直接引かれるので、
   * 置き方だけでは避けきれない形がある。追いかけ続けると図が縦に伸びすぎるので
   * 2 周で切り上げている（`layoutNodes` の表を参照）。
   * ここは **それ以上悪くならないこと**を見張る掛け金。良くしたら数字を下げる。
   */
  it("乱数で作ったつながりでも、ノードは重ならない（線は本数を押さえる）", () => {
    let seed = 20261213;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let nodeOverlaps = 0;
    let edgeCrossings = 0;
    for (let trial = 0; trial < 60; trial++) {
      const n = 4 + Math.floor(rnd() * 14);
      const ids = Array.from({ length: n }, (_, i) => `n${i}`);
      const edges: { from: string; to: string }[] = [];
      for (let i = 1; i < n; i++) {
        // 必ず誰かにつなぐ（孤立させない）。前のどれかへ
        edges.push({ from: ids[Math.floor(rnd() * i)], to: ids[i] });
        // ときどきもう 1 本 ―― これが列を飛び越える線になる
        if (rnd() < 0.45) edges.push({ from: ids[Math.floor(rnd() * i)], to: ids[i] });
      }
      const { nodeHits, edgeHits } = check(ids, edges);
      nodeOverlaps += nodeHits.length;
      edgeCrossings += edgeHits.length;
    }
    expect(nodeOverlaps).toBe(0);
    expect(edgeCrossings).toBeLessThanOrEqual(83); // 避ける前は 263 本
  });

  it("通り道のために置いた点は返さない", () => {
    const ids = ["a", "m", "z"];
    const edges = [
      { from: "a", to: "z" },
      { from: "a", to: "m" },
      { from: "m", to: "z" },
    ];
    const { pos } = check(ids, edges);
    expect(Object.keys(pos).sort()).toEqual(["a", "m", "z"]);
  });
});
