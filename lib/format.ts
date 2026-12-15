import type { AttributeDef, AttributeOrigin, DefSource } from "@/lib/ontology/schema";

export function rawCellText(value: unknown): string {
  return value === undefined || value === null || value === "" ? "—" : String(value);
}

export function tableSizeText(rows: number, columns: number): string {
  return `${rows.toLocaleString("ja-JP")} 行 · ${columns.toLocaleString("ja-JP")} 列`;
}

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

export function sourceLabel(s: DefSource | undefined): string | undefined {
  if (!s) return undefined;
  return s.documentLabel || s.documentId;
}
