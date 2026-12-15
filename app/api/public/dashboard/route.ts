import { NextResponse } from "next/server";
import { publicView } from "@/lib/publish/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const view = await publicView(sp.get("key") ?? "");
  if (!view) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json(view, {
    headers: { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" },
  });
}
