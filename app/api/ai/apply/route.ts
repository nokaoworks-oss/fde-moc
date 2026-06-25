import { NextResponse } from "next/server";
import { ontologyDiff } from "@/lib/ai/types";
import { applyOntologyDiff } from "@/lib/defs/apply";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { diff } → AI提案の「確定」。差分を defs に適用し、データ・集計を追従させる。 */
export async function POST(req: Request) {
  const parsed = ontologyDiff.safeParse((await req.json())?.diff);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid diff" }, { status: 400 });
  }
  const applied = await applyOntologyDiff(parsed.data);
  return NextResponse.json({ ok: true, applied });
}
