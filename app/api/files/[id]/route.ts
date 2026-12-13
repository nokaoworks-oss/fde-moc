import { NextResponse } from "next/server";
import { withRoute } from "@/lib/api/with-validation";
import { getFile } from "@/lib/ontology/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/files/{id} → ファイルの中身（ダウンロード）。
 *
 * **画面に埋め込ませない。** 利用者が上げたファイルは中身を信用できないので、
 * 必ず attachment＋octet-stream で返し、ブラウザが HTML や SVG として解釈して
 * このサイトの権限でスクリプトを動かすことを防ぐ。
 */
async function getRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const f = await getFile(id);
  if (!f) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new NextResponse(f.data as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Content-Length": String(f.data.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
export const GET = withRoute(getRoute);
