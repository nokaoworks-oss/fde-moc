import { NextResponse } from "next/server";
import { loadScenarios } from "@/lib/ai/scenarios";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 入力欄のサンプル文（defs から）。コンポーネントに業務文言を直書きしない。 */
async function getRoute() {
  const { examples } = await loadScenarios();
  return NextResponse.json({ examples });
}

export const GET = withRoute(getRoute);
