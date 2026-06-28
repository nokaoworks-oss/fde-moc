import type {
  ActionAgent,
  ActionDecideRequest,
  ActionDecision,
} from "@/lib/ai/types";

/**
 * 汎用モックのアクションエージェント。指示文と各アクションのラベルの
 * 最長共通部分文字列でスコアし、最も合うアクションを選ぶ。
 * 特定のアクション名を直書きしないので、defs に足した任意のアクションに対応する。
 * 本物（LLM）実装に差し替えても契約（ActionAgent）は不変。
 */
function longestCommonSubstring(a: string, b: string): number {
  let best = 0;
  const dp = Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev + 1;
        if (dp[j] > best) best = dp[j];
      } else {
        dp[j] = 0;
      }
      prev = tmp;
    }
  }
  return best;
}

export class MockActionAgent implements ActionAgent {
  async decide(req: ActionDecideRequest): Promise<ActionDecision> {
    const text = req.instruction.trim();
    let bestId: string | null = null;
    let bestScore = 0;
    for (const a of req.actions) {
      const score = longestCommonSubstring(text, a.label);
      if (score > bestScore) {
        bestScore = score;
        bestId = a.id;
      }
    }
    // 2文字以上一致したものだけ採用（誤爆を避ける）
    if (bestId && bestScore >= 2) return { kind: "run", actionId: bestId };
    return {
      kind: "none",
      message: "指示に合う実行可能な操作が見つかりませんでした。",
    };
  }
}
