/** リネージのノード・辺・状態（画面と API の共通語彙）。 */

export type LineageNodeKind =
  | "dataset"
  | "derived"
  | "pipeline"
  | "object"
  | "dashboard"
  | "app";

/**
 * ノードに重ねる状態。Foundry の「ノード配色条件」に当たる。
 * 画面はこれを見て色を決めるだけで、判定はしない（判定は API 側 1 か所）。
 */
export type LineageState = {
  /** 直近のビルド結果。履歴が無ければ "never"。 */
  build: "succeeded" | "failed" | "running" | "canceled" | "never";
  /** 最後に成功したビルドの時刻と所要時間。 */
  lastBuiltAt?: string;
  buildMs?: number;
  /**
   * 最新性（Foundry の Out-of-date）。
   * data: 直接の入力が自分より新しければ "parent"、もっと上流だけが新しければ "ancestor"。
   * logic: 作ったときの定義の指紋と、いまの定義が食い違う。
   */
  outOfDate: { data: "parent" | "ancestor" | null; logic: boolean };
  /** 未解決の Issue 件数。 */
  openIssues: number;
  rowCount?: number;
  /** 列名（「探す」で列名から引くため。データセットのみ）。 */
  columns?: string[];
};

export type LineageNode = {
  id: string;
  label: string;
  kind: LineageNodeKind;
  depth: number;
  state: LineageState;
};

export type LineageEdge = { id: string; from: string; to: string; label?: string };
