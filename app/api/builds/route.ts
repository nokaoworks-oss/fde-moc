import { NextResponse } from "next/server";
import { z } from "zod";
import { listBuilds } from "@/lib/builds/store";
import { submitBuild } from "@/lib/builds/queue";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function currentBranch(req: Request): string {
  const m = req.headers.get("cookie")?.match(/(?:^|; )fdemoc_branch=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "main";
}

async function getRoute() {
  return NextResponse.json({ builds: await listBuilds() });
}

const body = z.object({
  target: z.string().min(1),
  executor: z.string().optional(),
});

async function postRoute(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const build = await submitBuild({
    target: parsed.data.target,
    executor: parsed.data.executor ?? "あなた",
    branch: currentBranch(req),
  });
  return NextResponse.json({ ok: true, build });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
