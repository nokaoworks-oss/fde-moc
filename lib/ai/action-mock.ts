import type {
  ActionAgent,
  ActionDecideRequest,
  ActionDecision,
} from "@/lib/ai/types";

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
    if (bestId && bestScore >= 2) return { kind: "run", actionId: bestId };
    return {
      kind: "none",
      message: "指示に合う実行可能な操作が見つかりませんでした。",
    };
  }
}
