import { NextResponse } from "next/server";
import { runAllPipelines } from "@/lib/pipeline/run";
import { countByType } from "@/lib/ontology/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 現在の取込状況（type→件数） */
export async function GET() {
  return NextResponse.json({ counts: await countByType() });
}

/** 取込パイプラインを実行（ストア初期化→サンプル取込→連鎖再計算） */
export async function POST() {
  const summary = await runAllPipelines();
  return NextResponse.json({ summary, counts: await countByType() });
}
