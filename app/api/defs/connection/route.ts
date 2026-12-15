import { NextResponse } from "next/server";
import { z } from "zod";
import { connectionDef, type ConnectionDef } from "@/lib/ontology/schema";
import { writeConnectionDef, loadRegistry } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ connection: connectionDef });

export const POST = withValidation(body, async ({ connection }) => {
  const saved = await writeConnectionDef(await keepSecrets(connection));
  return NextResponse.json({ ok: true, id: saved.id });
});

async function keepSecrets(next: ConnectionDef): Promise<ConnectionDef> {
  const before = (await loadRegistry()).connections.find((c) => c.id === next.id);
  if (!before) return next;
  const given = (hs: { key: string; value: string }[]) => hs.filter((h) => h.value !== "");
  const inherit = (
    nextUrl: string,
    beforeUrl: string | undefined,
    nextHeaders: { key: string; value: string }[],
    beforeHeaders: { key: string; value: string }[],
  ) => {
    const mine = given(nextHeaders);
    if (mine.length) return mine;
    return sameOrigin(nextUrl, beforeUrl) ? beforeHeaders : [];
  };
  return {
    ...next,
    ...(next.source?.kind === "rest"
      ? {
          source: {
            ...next.source,
            headers: inherit(
              next.source.url,
              before.source?.kind === "rest" ? before.source.url : undefined,
              next.source.headers,
              before.source?.kind === "rest" ? before.source.headers : [],
            ),
          },
        }
      : {}),
    ...(next.outbound
      ? {
          outbound:
            next.outbound.kind === "rest"
              ? {
                  ...next.outbound,
                  headers: inherit(
                    next.outbound.url,
                    before.outbound?.kind === "rest" ? before.outbound.url : undefined,
                    next.outbound.headers,
                    before.outbound?.kind === "rest" ? before.outbound.headers : [],
                  ),
                }
              : next.outbound,
        }
      : {}),
  };
}

function sameOrigin(a: string, b: string | undefined): boolean {
  if (!b) return false;
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
