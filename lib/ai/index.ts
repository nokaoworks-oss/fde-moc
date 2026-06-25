import type { StructuringEngine } from "@/lib/ai/types";
import { MockStructuringEngine } from "@/lib/ai/mock";

/**
 * 構造化エンジンの選択。既定はモック。
 * ANTHROPIC_API_KEY があれば本物に差し替え（同一インターフェースなので呼び出し側は不変）。
 */
export function getStructuringEngine(): StructuringEngine {
  if (process.env.ANTHROPIC_API_KEY) {
    // 後日: return new AnthropicStructuringEngine();
    // キー設定後に lib/ai/anthropic.ts を有効化するだけで本物に切り替わる。
  }
  return new MockStructuringEngine();
}
