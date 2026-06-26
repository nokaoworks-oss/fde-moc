import { NextResponse } from "next/server";
import { loadScenarios } from "@/lib/ai/scenarios";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 入力欄のサンプル文（defs から）。コンポーネントに業務文言を直書きしない。 */
export async function GET() {
  const { examples } = await loadScenarios();
  return NextResponse.json({ examples });
}
