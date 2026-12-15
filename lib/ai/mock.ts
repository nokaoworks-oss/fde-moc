import type {
  StructuringEngine,
  StructureRequest,
  StructureResponse,
} from "@/lib/ai/types";
import { loadScenarios } from "@/lib/ai/scenarios";

export class MockStructuringEngine implements StructuringEngine {
  async next(req: StructureRequest): Promise<StructureResponse> {
    const file = await loadScenarios();
    const text = [req.memo, ...req.history.map((h) => h.content)].join(" ");
    const scenario =
      file.scenarios.find((s) => s.match.some((k) => text.includes(k))) ??
      file.scenarios.find((s) => s.id === file.default) ??
      file.scenarios[0];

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
