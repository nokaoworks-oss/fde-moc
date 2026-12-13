import { NextResponse } from "next/server";
import { z } from "zod";
import { withRoute, withValidation, errorResponse } from "@/lib/api/with-validation";
import { EntryError, getEntryRecord, saveEntryRecord } from "@/lib/apps/entry-records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function entryResponse(e: unknown): NextResponse {
  if (e instanceof EntryError)
    return NextResponse.json({ error: e.message, errors: e.errors }, { status: e.status });
  return errorResponse(e);
}

/** GET /api/dashboard/records?app=&key= → 記録 1 件（値・読んだときの姿・作成/更新の来歴）。 */
async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const app = sp.get("app");
  const key = sp.get("key");
  if (!app || !key) return NextResponse.json({ error: "app,key required" }, { status: 400 });
  try {
    return NextResponse.json(await getEntryRecord(app, key));
  } catch (e) {
    return entryResponse(e);
  }
}
export const GET = withRoute(getRoute);

const body = z.object({
  app: z.string().min(1),
  /** 省くと新しい記録を作る。付けると、その主キーの記録を訂正する */
  key: z.string().min(1).optional(),
  values: z.record(z.string(), z.string()),
  /** 訂正のとき、読んだときの姿（GET が返したもの）。付けると、先を越されていたら止める */
  baseRevision: z.string().optional(),
});

/**
 * POST /api/dashboard/records
 * 書き込み先はアプリの定義が決める（ここでは受けない）。値は入力先の列の型と、
 * アプリに置かれた入力欄で検証し、誤りが 1 つでもあれば何も書かない。
 */
export const POST = withValidation(body, async ({ app, key, values, baseRevision }) => {
  try {
    const r = await saveEntryRecord({ appId: app, key, values, baseRevision });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return entryResponse(e);
  }
});
