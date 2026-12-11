import { NextResponse } from "next/server";
import { publicView, chosenFromParams } from "@/lib/publish/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 一般公開のダッシュボード（API）。**アカウントを持たない人が開く口のひとつ**。
 *
 * `withRoute` を通さない ―― あれはログインと権限を要求する。ここは要求しないので、
 * 守るものは `lib/publish/page.ts` の `publicView` に 1 か所で書いてある。
 * 画面（`app/(public)/d/[key]`）も同じ関数を通るので、片方だけ緩むことがない。
 *
 * 画面はこの API を使わない（サーバで描いてクライアント JS を送らない）。
 * この口は外のシステムや別サーバの公開サイト向けに残してある。
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const view = await publicView(sp.get("key") ?? "", chosenFromParams(sp));
  if (!view) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json(view, {
    headers: { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" },
  });
}
