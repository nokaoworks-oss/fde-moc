import { z } from "zod";
import { attributeDef } from "@/lib/ontology/schema";

/**
 * AI 構造化レイヤーの「契約」。
 * mock 実装も本物の Anthropic 実装もこの型に従う（差し替えても呼び出し側は不変）。
 */

/** Ontology への変更提案（デモでは「属性の追加」に限定） */
export const ontologyDiff = z.object({
  addAttributes: z.array(
    z.object({
      objectType: z.string(), // 追加先オブジェクト type
      attribute: attributeDef, // 追加する属性（origin="ai" を想定）
    }),
  ),
});
export type OntologyDiff = z.infer<typeof ontologyDiff>;

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type StructureRequest = {
  memo: string; // 現場の断片メモ
  history: ChatTurn[]; // それまでの問答
};

/** AI の応答: さらに問う（question）か、提案を出す（proposal） */
export type StructureResponse =
  | { kind: "question"; question: string; rationale?: string }
  | { kind: "proposal"; summary: string; diff: OntologyDiff };

export interface StructuringEngine {
  /** メモ＋これまでの問答から、次の問い or 変更提案を返す */
  next(req: StructureRequest): Promise<StructureResponse>;
}

/**
 * アクション実行エージェントの契約。自然文の指示を、実行可能なアクション部品
 * （defs 由来）から選ぶ。特定アクションを直書きしない＝任意の部品に対応。
 */
export type ActionDecideRequest = {
  instruction: string;
  actions: { id: string; label: string }[];
};
export type ActionDecision =
  | { kind: "run"; actionId: string }
  | { kind: "none"; message: string };

export interface ActionAgent {
  decide(req: ActionDecideRequest): Promise<ActionDecision>;
}

/**
 * モック用の「シナリオ台本」も defs（データ）側に置く。
 * モックエンジン（コード）は汎用で、台本の中身はここに依存しない。
 */
export const aiScenario = z.object({
  id: z.string(),
  match: z.array(z.string()), // memo/履歴に含まれるとこのシナリオを選ぶキーワード
  questions: z.array(
    z.object({ question: z.string(), rationale: z.string().optional() }),
  ),
  proposal: z.object({ summary: z.string(), diff: ontologyDiff }),
});
export type AiScenario = z.infer<typeof aiScenario>;

export const aiScenarioFile = z.object({
  default: z.string(), // どれにも一致しないときのシナリオid
  examples: z.array(z.string()).default([]), // 入力欄のサンプル
  scenarios: z.array(aiScenario),
});
export type AiScenarioFile = z.infer<typeof aiScenarioFile>;
