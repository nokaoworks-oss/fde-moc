import type { AttributeType } from "@/lib/ontology/schema";

/** 取込値を属性型に合わせて変換（最小限）。非構造化取込（Vision）の確定で使う。 */
export function coerce(value: unknown, type: AttributeType): unknown {
  const s = String(value ?? "").trim();
  if (s === "") return undefined;
  if (type === "number") return Number(s);
  if (type === "boolean") return ["true", "有", "yes", "1"].includes(s);
  return s;
}
