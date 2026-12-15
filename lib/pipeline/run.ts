import type { AttributeType } from "@/lib/ontology/schema";

export function coerce(value: unknown, type: AttributeType): unknown {
  const s = String(value ?? "").trim();
  if (s === "") return undefined;
  if (type === "number") return Number(s);
  if (type === "boolean") return ["true", "有", "yes", "1"].includes(s);
  return s;
}
