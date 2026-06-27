import { NextResponse } from "next/server";
import { writePipelineDef } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ノーコードのマッピング保存: パイプライン定義を検証して defs/pipelines に書く。 */
export async function POST(req: Request) {
  try {
    const saved = await writePipelineDef(await req.json());
    return NextResponse.json({ ok: true, id: saved.id });
  } catch {
    return NextResponse.json({ error: "invalid pipeline" }, { status: 400 });
  }
}
