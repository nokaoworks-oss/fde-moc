import type { LineageState } from "./types";

/**
 * ノードの配色条件（Foundry の Node coloring）。
 *
 * 凡例も 1 ノードの色も、どちらもこの 1 か所から取る。
 * 別々に書くと、色を足したときに凡例だけ古いままになる。
 */
export type ColorBy = "kind" | "build" | "outOfDate" | "issues" | "lastBuilt";

export const COLOR_BY_LABEL: Record<ColorBy, string> = {
  kind: "種類",
  build: "ビルド状態",
  outOfDate: "最新性",
  issues: "未解決 Issue",
  lastBuilt: "最後のビルドからの経過",
};

export type Swatch = { key: string; label: string; bg: string; border: string };

const GREY: Swatch = { key: "unknown", label: "対象外", bg: "#e8e8e8", border: "#b9b9b9" };

const BUILD: Swatch[] = [
  { key: "succeeded", label: "成功", bg: "#d6ecd9", border: "#86bd90" },
  { key: "failed", label: "失敗", bg: "#f5cfcf", border: "#d08080" },
  { key: "running", label: "実行中", bg: "#d0e8f2", border: "#7bb8d4" },
  { key: "canceled", label: "中止", bg: "#e4e0d4", border: "#b5ae99" },
  { key: "never", label: "まだビルドしていない", bg: "#eeeeee", border: "#c4c4c4" },
];

const OUT_OF_DATE: Swatch[] = [
  { key: "parent", label: "親に対して古い", bg: "#f5cfcf", border: "#d08080" },
  { key: "ancestor", label: "先祖に対して古い", bg: "#fadcd6", border: "#e8a79b" },
  { key: "logic", label: "ロジックが古い（定義だけ直した）", bg: "#f7ecc0", border: "#d9c36a" },
  { key: "fresh", label: "追いついている", bg: "#d6ecd9", border: "#86bd90" },
  GREY,
];

const ISSUES: Swatch[] = [
  { key: "many", label: "3 件以上", bg: "#f5cfcf", border: "#d08080" },
  { key: "some", label: "1〜2 件", bg: "#f7ecc0", border: "#d9c36a" },
  { key: "none", label: "なし", bg: "#d6ecd9", border: "#86bd90" },
];

const LAST_BUILT: Swatch[] = [
  { key: "hour", label: "1 時間以内", bg: "#d6ecd9", border: "#86bd90" },
  { key: "day", label: "1 日以内", bg: "#e3edc8", border: "#b0c47e" },
  { key: "week", label: "1 週間以内", bg: "#f7ecc0", border: "#d9c36a" },
  { key: "old", label: "1 週間より前", bg: "#fadcd6", border: "#e8a79b" },
  { key: "never", label: "まだビルドしていない", bg: "#eeeeee", border: "#c4c4c4" },
];

export const LEGENDS: Record<Exclude<ColorBy, "kind">, Swatch[]> = {
  build: BUILD,
  outOfDate: OUT_OF_DATE,
  issues: ISSUES,
  lastBuilt: LAST_BUILT,
};

const pick = (list: Swatch[], key: string): Swatch =>
  list.find((s) => s.key === key) ?? GREY;

/**
 * 1 ノードの色。凡例と同じ `key` を返すので、色と説明がずれない。
 * `now` を引数で受けるのは、経過時間の判定をテストできるようにするため。
 */
export function swatchOf(by: Exclude<ColorBy, "kind">, s: LineageState, now = Date.now()): Swatch {
  if (by === "build") return pick(BUILD, s.build);

  if (by === "outOfDate") {
    // データセット以外（パイプライン・オントロジー・利用側）は最新性の対象外。
    // 列を持つのはデータセットだけなので、それを目印にする。
    if (s.columns === undefined) return GREY;
    if (s.outOfDate.data === "parent") return pick(OUT_OF_DATE, "parent");
    if (s.outOfDate.data === "ancestor") return pick(OUT_OF_DATE, "ancestor");
    if (s.outOfDate.logic) return pick(OUT_OF_DATE, "logic");
    return pick(OUT_OF_DATE, "fresh");
  }

  if (by === "issues") {
    if (s.openIssues >= 3) return pick(ISSUES, "many");
    if (s.openIssues >= 1) return pick(ISSUES, "some");
    return pick(ISSUES, "none");
  }

  if (!s.lastBuiltAt) return pick(LAST_BUILT, "never");
  const age = now - Date.parse(s.lastBuiltAt);
  if (age < 3_600_000) return pick(LAST_BUILT, "hour");
  if (age < 86_400_000) return pick(LAST_BUILT, "day");
  if (age < 604_800_000) return pick(LAST_BUILT, "week");
  return pick(LAST_BUILT, "old");
}
