import { NextResponse } from "next/server";
import { z } from "zod";
import { listIssues, createIssue, setIssueStatus } from "@/lib/issues/store";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** issue 一覧（open 先頭・新しい順） */
async function getRoute() {
  return NextResponse.json({ issues: await listIssues() });
}

const postBody = z.object({
  title: z.string().min(1),
  body: z.string().optional(),
  target: z.string().optional(),
});

/** issue 作成 */
async function postRoute(req: Request) {
  const parsed = postBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  return NextResponse.json({ ok: true, issue: await createIssue(parsed.data) });
}

const patchBody = z.object({
  id: z.string().min(1),
  status: z.enum(["open", "closed"]),
});

/** issue の open/closed 切替 */
async function patchRoute(req: Request) {
  const parsed = patchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  await setIssueStatus(parsed.data.id, parsed.data.status);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
export const PATCH = withRoute(patchRoute);
