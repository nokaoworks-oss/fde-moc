import { z } from "zod";
import { attributeDef, type AttributeDef } from "@/lib/ontology/schema";

export const ontologyDiff = z.object({
  addAttributes: z.array(
    z.object({
      objectType: z.string(),
      attribute: attributeDef,
    }),
  ),
});
export type OntologyDiff = z.infer<typeof ontologyDiff>;

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type StructureRequest = {
  memo: string;
  history: ChatTurn[];
};

export type StructureResponse =
  | { kind: "question"; question: string; rationale?: string }
  | { kind: "proposal"; summary: string; diff: OntologyDiff };

export interface StructuringEngine {
  next(req: StructureRequest): Promise<StructureResponse>;
}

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

export type VisionSource = {
  filename: string;
  mediaType: string;
  dataBase64: string;
};

export const extractedField = z.object({
  attribute: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]),
});
export type ExtractedField = z.infer<typeof extractedField>;

export const visionExtraction = z.object({
  fields: z.array(extractedField),
  note: z.string().optional(),
});
export type VisionExtraction = z.infer<typeof visionExtraction>;

export type VisionExtractRequest = {
  source: VisionSource;
  object: string;
  attributes: AttributeDef[];
};

export interface VisionExtractor {
  extract(req: VisionExtractRequest): Promise<VisionExtraction>;
}

export const visionSample = z.object({
  id: z.string(),
  label: z.string(),
  object: z.string(),
  match: z.array(z.string()).default([]),
  extract: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean()]),
  ),
  note: z.string().optional(),
});
export type VisionSample = z.infer<typeof visionSample>;

export const visionSampleFile = z.object({
  samples: z.array(visionSample),
});
export type VisionSampleFile = z.infer<typeof visionSampleFile>;

export const aiScenario = z.object({
  id: z.string(),
  match: z.array(z.string()),
  questions: z.array(
    z.object({ question: z.string(), rationale: z.string().optional() }),
  ),
  proposal: z.object({ summary: z.string(), diff: ontologyDiff }),
});
export type AiScenario = z.infer<typeof aiScenario>;

export const aiScenarioFile = z.object({
  default: z.string(),
  examples: z.array(z.string()).default([]),
  scenarios: z.array(aiScenario),
});
export type AiScenarioFile = z.infer<typeof aiScenarioFile>;
