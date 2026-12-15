import { NextResponse } from "next/server";
import { z } from "zod";
import { listProposals, createProposal } from "@/lib/branches/store";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json({ proposals: await listProposals() });
}

const postBody = z.object({
  branch: z.string().min(1),
  title: z.string().min(1),
  note: z.string().optional(),
  createdBy: z.string().optional(),
});

async function postRoute(req: Request) {
  const parsed = postBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const proposal = await createProposal({
    branch: parsed.data.branch,
    title: parsed.data.title,
    note: parsed.data.note,
    createdBy: parsed.data.createdBy ?? "あなた",
  });
  return NextResponse.json({ ok: true, proposal });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
