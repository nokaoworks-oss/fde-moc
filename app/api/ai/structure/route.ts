import { NextResponse } from "next/server";
import { getStructuringEngine } from "@/lib/ai";
import type { ChatTurn } from "@/lib/ai/types";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { memo, history } → 次の問い or 変更提案（mock/本物共通の契約） */
async function postRoute(req: Request) {
  const body = (await req.json()) as { memo?: string; history?: ChatTurn[] };
  const memo = body.memo?.trim();
  if (!memo) return NextResponse.json({ error: "memo required" }, { status: 400 });
  const engine = getStructuringEngine();
  const res = await engine.next({ memo, history: body.history ?? [] });
  return NextResponse.json(res);
}

export const POST = withRoute(postRoute);
