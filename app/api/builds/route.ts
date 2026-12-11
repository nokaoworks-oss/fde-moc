import { NextResponse } from "next/server";
import { z } from "zod";
import { listBuilds } from "@/lib/builds/store";
import { submitBuild } from "@/lib/builds/queue";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 現在ブランチを cookie から読む（全アプリ共通の作業空間）。 */
function currentBranch(req: Request): string {
  const m = req.headers.get("cookie")?.match(/(?:^|; )fdemoc_branch=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "main";
}

/** ビルド一覧 */
async function getRoute() {
  return NextResponse.json({ builds: await listBuilds() });
}

const body = z.object({
  target: z.string().min(1), // 対象データセットID
  executor: z.string().optional(),
});

/** ビルドを実行（対象データセットのパイプライン再計算を記録） */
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
