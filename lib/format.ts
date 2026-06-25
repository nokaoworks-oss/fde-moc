import type { AttributeDef } from "@/lib/ontology/schema";

/** 属性値を表示用テキストに整形（スキーマ駆動UIの共通ロジック・クライアント安全） */
export function cellText(
  attr: AttributeDef | undefined,
  value: unknown,
): string {
  if (value === undefined || value === null || value === "") return "—";
  if (attr?.type === "boolean") return value ? "はい" : "いいえ";
  if (attr?.type === "integer" || attr?.type === "number") {
    const n = Number(value);
    if (!Number.isNaN(n)) {
      const isYen = attr.name.includes("amount") || attr.label.includes("額");
      return isYen ? `¥${n.toLocaleString()}` : n.toLocaleString();
    }
  }
  return String(value);
}
