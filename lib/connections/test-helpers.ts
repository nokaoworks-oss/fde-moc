import type { ConnectionDef } from "@/lib/ontology/schema";

export function restSource(c: ConnectionDef) {
  if (c.source?.kind !== "rest") throw new Error("REST の接続ではありません");
  return c.source;
}

export function restOutboundOf(c: ConnectionDef) {
  if (c.outbound?.kind !== "rest") throw new Error("REST の送信設定ではありません");
  return c.outbound;
}

export function headersOf(x: unknown): { key: string; value: string }[] {
  return ((x as { headers?: { key: string; value: string }[] })?.headers ?? []);
}
