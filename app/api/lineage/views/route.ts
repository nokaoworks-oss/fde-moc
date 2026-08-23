import { NextResponse } from "next/server";
import { loadRegistry, writeLineageViewDef, deleteLineageViewDef } from "@/lib/defs/loader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const reg = await loadRegistry();
  return NextResponse.json({ views: reg.lineageViews });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  try {
    const saved = await writeLineageViewDef(body);
    return NextResponse.json(saved, { status: 201 });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "invalid" },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request) {
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id)
    return NextResponse.json({ error: "id required" }, { status: 400 });
  await deleteLineageViewDef(id);
  return NextResponse.json({ ok: true });
}
