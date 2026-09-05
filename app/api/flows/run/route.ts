import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { runFlow } from "@/lib/flows/engine";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  flowId: z.string().min(1),
  type: z.string().min(1),
  id: z.string().min(1),
});

/** POST { flowId, type, id } → 業務フロー（合成部品）を順に実行。 */
async function postRoute(req: Request) {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const { flowId, type, id } = parsed.data;
  const reg = await loadRegistry();
  const result = await runFlow(reg.flows, reg.actions, reg.rules, flowId, type, id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true, ran: result.ran });
}

export const POST = withRoute(postRoute);
