import type { AttributeDef, AttributeOrigin, DefSource } from "@/lib/ontology/schema";

/** 属性値を表示用テキストに整形（スキーマ駆動UIの共通ロジック・クライアント安全） */
export function cellText(
  attr: AttributeDef | undefined,
  value: unknown,
): string {
  if (value === undefined || value === null || value === "") return "—";
  if (attr?.type === "boolean") return value ? "はい" : "いいえ";
  if (attr?.type === "number") {
    const n = Number(value);
    if (!Number.isNaN(n)) {
      const isYen = attr.name.includes("amount") || attr.label.includes("額");
      return isYen ? `¥${n.toLocaleString()}` : n.toLocaleString();
    }
  }
  return String(value);
}

/**
 * 属性の出所ラベル（画面共通）。
 * 出所を増やしたときに直し忘れる場所を作らないよう、1 か所に置く。
 */
export function originLabel(origin: AttributeOrigin): string {
  switch (origin) {
    case "ai":
      return "AI追加";
    case "pipeline":
      return "パイプライン";
    case "requirement":
      return "要件マップ";
    case "manual":
      return "追加";
    case "seed":
      return "";
  }
}

/**
 * 出所を人が読む 1 行にする（画面共通）。
 *
 * 出所は定義に記録してあるのに、どの画面も読んでいなかった（記録しただけの死んだ
 * データだった）。複数のヒアリングから 1 つのオントロジーに取り込むと、
 * **どの話から生まれた型なのか**が分からなくなる ―― 同じ概念を広げているのか、
 * 別物を間違って混ぜているのかが区別できない。
 *
 * 出所システムの名前（depsmind 等）は出さない。機械名を人に見せる意味がなく、
 * いまは要件マップしか無いので、増えたときに考える。
 */
export function sourceLabel(s: DefSource | undefined): string | undefined {
  if (!s) return undefined;
  return s.documentLabel || s.documentId;
}
