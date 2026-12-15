import { NextResponse } from "next/server";
import { computeDashboard } from "@/lib/dashboard/compute";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id") ?? undefined;
  const chosen: Record<string, string> = {};
  for (const [k, v] of sp) if (k.startsWith("p_")) chosen[k.slice(2)] = v;
  const dash = await computeDashboard(id, chosen);
  if (!dash) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(dash);
}

export const GET = withRoute(getRoute);
