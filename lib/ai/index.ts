import type { StructuringEngine, ActionAgent } from "@/lib/ai/types";
import { MockStructuringEngine } from "@/lib/ai/mock";
import { MockActionAgent } from "@/lib/ai/action-mock";

/**
 * AIエンジンの選択。既定はモック。
 * ANTHROPIC_API_KEY があれば本物に差し替え（同一インターフェースなので呼び出し側は不変）。
 */
export function getStructuringEngine(): StructuringEngine {
  if (process.env.ANTHROPIC_API_KEY) {
    // 後日: return new AnthropicStructuringEngine();
  }
  return new MockStructuringEngine();
}

export function getActionAgent(): ActionAgent {
  if (process.env.ANTHROPIC_API_KEY) {
    // 後日: return new AnthropicActionAgent();
  }
  return new MockActionAgent();
}
