import type {
  StructuringEngine,
  StructureRequest,
  StructureResponse,
} from "@/lib/ai/types";
import { loadScenarios } from "@/lib/ai/scenarios";

/**
 * 汎用モックエンジン: 台本（質問・提案差分）は defs/ai-scenarios.json に置き、
 * ここには業務固有の文言・差分を一切持たない。本物の Anthropic 実装と同一インターフェース。
 *
 * - memo/履歴のキーワードでシナリオを選択（defs の match）
 * - これまでの AI 発話数ぶん質問を返し、尽きたら提案を返す
 */
export class MockStructuringEngine implements StructuringEngine {
  async next(req: StructureRequest): Promise<StructureResponse> {
    const file = await loadScenarios();
    const text = [req.memo, ...req.history.map((h) => h.content)].join(" ");
    const scenario =
      file.scenarios.find((s) => s.match.some((k) => text.includes(k))) ??
      file.scenarios.find((s) => s.id === file.default) ??
      file.scenarios[0];

    // 台本が未設定（まっさらな基盤）のときは提案せず、設定が必要な旨を返す。
    if (!scenario) {
      return {
        kind: "question",
        question:
          "AIの台本が未設定です（defs/ai-scenarios.json）。台本を追加すると、メモから属性の追加提案を返せます。",
      };
    }

    const asked = req.history.filter((h) => h.role === "assistant").length;
    if (asked < scenario.questions.length) {
      const q = scenario.questions[asked];
      return { kind: "question", question: q.question, rationale: q.rationale };
    }
    return {
      kind: "proposal",
      summary: scenario.proposal.summary,
      diff: scenario.proposal.diff,
    };
  }
}
