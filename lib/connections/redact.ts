import type { OntologyRegistry } from "@/lib/ontology/schema";

export function redactRegistry(reg: OntologyRegistry): OntologyRegistry {
  const keysOnly = (hs: { key: string; value: string; valueFrom?: string }[]) =>
    hs.map((h) => ({ key: h.key, value: "", ...(h.valueFrom ? { valueFrom: h.valueFrom } : {}) }));
  const withKeysOnly = <T extends { headers?: { key: string; value: string; valueFrom?: string }[] }>(
    x: T,
  ): T => ({ ...x, headers: keysOnly(x.headers ?? []) });
  return {
    ...reg,
    connections: reg.connections.map((c) => ({
      ...c,
      ...(c.source
        ? { source: c.source.kind === "file" ? c.source : withKeysOnly(c.source) }
        : {}),
      ...(c.outbound
        ? { outbound: c.outbound.kind === "file" ? c.outbound : withKeysOnly(c.outbound) }
        : {}),
    })),
  };
}
