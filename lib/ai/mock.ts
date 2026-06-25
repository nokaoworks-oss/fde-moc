import type {
  StructuringEngine,
  StructureRequest,
  StructureResponse,
  OntologyDiff,
} from "@/lib/ai/types";

/**
 * 台本付きモックの構造化エンジン。
 * 本物の Anthropic 実装（anthropic.ts）と同一インターフェース。差し替えても呼び出し側は不変。
 *
 * 2つのシナリオを多段問答（2往復→提案）で再現:
 *  A) 平時の変化: 医療的ケア / ペット同伴（要支援者名簿・避難所へ属性追加）
 *  B) 有事の変化: 第2次調査（家屋被害調査へ属性追加→支援金が再算定される）
 */

const DAMAGE_LEVELS = [
  "全壊",
  "大規模半壊",
  "中規模半壊",
  "半壊",
  "準半壊",
  "一部損壊",
];

function pickScenario(req: StructureRequest): "A" | "B" {
  const text = [req.memo, ...req.history.map((h) => h.content)].join(" ");
  if (/再調査|第2次|第二次|不服|認定/.test(text)) return "B";
  return "A";
}

const SCRIPT: Record<
  "A" | "B",
  { questions: { question: string; rationale: string }[]; proposal: { summary: string; diff: OntologyDiff } }
> = {
  A: {
    questions: [
      {
        question:
          "メモありがとうございます。これは『要支援者名簿（個別避難計画）』に新しい項目を持たせる、という理解で合っていますか？ まず『医療的ケアの有無』を記録したいですか？",
        rationale: "断片メモを、どのオブジェクトの属性かに対応づけて言語化を促す。",
      },
      {
        question:
          "なるほど。医療的ケアが必要な方は避難先の受入条件にも関わります。『ペット同伴の有無』も併せて把握しますか？ またこれらは避難所側の『医療対応可否』『ペット可否』とも紐づけるべきでは？",
        rationale: "一般論（避難所運営）から抜け漏れ＝関連オブジェクトへの波及を補完する。",
      },
    ],
    proposal: {
      summary:
        "要支援者名簿に「医療的ケアの有無」「ペット同伴」を、避難所に「医療対応可否」「ペット可否」を追加します。差分を確認して確定してください。",
      diff: {
        addAttributes: [
          {
            objectType: "support_registry",
            attribute: { name: "medical_care", label: "医療的ケアの有無", type: "enum", options: ["有", "無"], pii: true, origin: "ai" },
          },
          {
            objectType: "support_registry",
            attribute: { name: "pet", label: "ペット同伴", type: "enum", options: ["有", "無"], origin: "ai" },
          },
          {
            objectType: "shelter",
            attribute: { name: "medical_ok", label: "医療対応可否", type: "enum", options: ["可", "不可"], origin: "ai" },
          },
          {
            objectType: "shelter",
            attribute: { name: "pet_ok", label: "ペット可否", type: "enum", options: ["可", "不可"], origin: "ai" },
          },
        ],
      },
    },
  },
  B: {
    questions: [
      {
        question:
          "被害認定への不服に対応する『第2次調査（再調査）』の話ですね。これは『家屋被害調査』に再調査の希望を記録する、という理解で合っていますか？",
        rationale: "有事の運用変更を、被害調査オブジェクトの属性として言語化する。",
      },
      {
        question:
          "再調査の結果で被害程度が変わると、生活再建支援金の支給区分・支給額が再算定されます。『再調査後の被害程度』も別項目として残し、履歴を保持しますか？",
        rationale: "連鎖（被害程度→支援金）への波及と、再算定根拠の保持を確認する。",
      },
    ],
    proposal: {
      summary:
        "家屋被害調査に「第2次調査希望」と「再調査後の被害程度」を追加します。確定後、支援金が自動で再算定されます。",
      diff: {
        addAttributes: [
          {
            objectType: "damage_survey",
            attribute: { name: "second_survey_requested", label: "第2次調査希望", type: "boolean", origin: "ai" },
          },
          {
            objectType: "damage_survey",
            attribute: { name: "damage_level_revised", label: "再調査後の被害程度", type: "enum", options: DAMAGE_LEVELS, origin: "ai" },
          },
        ],
      },
    },
  },
};

export class MockStructuringEngine implements StructuringEngine {
  async next(req: StructureRequest): Promise<StructureResponse> {
    const scenario = pickScenario(req);
    const script = SCRIPT[scenario];
    // これまでに AI が出した質問数 = assistant の発話数
    const asked = req.history.filter((h) => h.role === "assistant").length;
    if (asked < script.questions.length) {
      const q = script.questions[asked];
      return { kind: "question", question: q.question, rationale: q.rationale };
    }
    return { kind: "proposal", summary: script.proposal.summary, diff: script.proposal.diff };
  }
}
