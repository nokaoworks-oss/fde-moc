import { NextResponse } from "next/server";
import { searchReadable } from "@/lib/ontology/search";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim();
  if (!q) return NextResponse.json({ results: [] });
  const { results } = await searchReadable(q);
  return NextResponse.json({ results });
}

export const GET = withRoute(getRoute);
