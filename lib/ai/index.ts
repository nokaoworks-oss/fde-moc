import type {
  StructuringEngine,
  ActionAgent,
  VisionExtractor,
} from "@/lib/ai/types";
import { MockStructuringEngine } from "@/lib/ai/mock";
import { MockActionAgent } from "@/lib/ai/action-mock";
import { MockVisionExtractor } from "@/lib/ai/vision-mock";
// 本物 Vision (AnthropicVisionExtractor) は課金が必要なため現在は無効。
// 差し替え用の実装は lib/ai/vision-anthropic.ts に残置（他エンジンの「後日」スタブと同様）。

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

/**
 * Vision 取込エンジン。現状は常にモック（台本）を返す。
 * 本物（画像/PDFを Claude Vision で読む）は課金が必要なため無効化中。
 * 課金が解消したら lib/ai/vision-anthropic.ts の AnthropicVisionExtractor を返すよう差し替える
 * （契約 VisionExtractor は不変なので呼び出し側は変えない）。
 */
export function getVisionExtractor(): VisionExtractor {
  // 後日（課金解消後）: if (process.env.ANTHROPIC_API_KEY) return new AnthropicVisionExtractor();
  return new MockVisionExtractor();
}
