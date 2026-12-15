import type {
  StructuringEngine,
  ActionAgent,
  VisionExtractor,
} from "@/lib/ai/types";
import { MockStructuringEngine } from "@/lib/ai/mock";
import { MockActionAgent } from "@/lib/ai/action-mock";
import { MockVisionExtractor } from "@/lib/ai/vision-mock";

export function getStructuringEngine(): StructuringEngine {
  if (process.env.ANTHROPIC_API_KEY) {
  }
  return new MockStructuringEngine();
}

export function getActionAgent(): ActionAgent {
  if (process.env.ANTHROPIC_API_KEY) {
  }
  return new MockActionAgent();
}

export function getVisionExtractor(): VisionExtractor {
  return new MockVisionExtractor();
}
