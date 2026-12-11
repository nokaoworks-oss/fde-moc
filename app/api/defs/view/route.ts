import { NextResponse } from "next/server";
import { z } from "zod";
import { viewDef } from "@/lib/ontology/schema";
import { writeViewDef, readDefs } from "@/lib/defs/loader";
import { createOrReplaceView, listDatasets } from "@/lib/datasets/store";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ view: viewDef });

/**
 * ビューを保存する。DuckDB の VIEW を作ってから defs に宣言を書く。
 *
 * **順番を逆にしない。** 先に宣言を書いて VIEW の作成に失敗すると、
 * 「定義はあるのに読めないビュー」が残り、画面には出るのに開くと落ちる。
 */
export const POST = withValidation(body, async ({ view }) => {
  try {
    const meta = await createOrReplaceView(view);
    await writeViewDef(view);
    return NextResponse.json({ ok: true, dataset: meta });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
});

/** 保存済みビューの一覧（定義と、それが作ったデータセット）。 */
export async function GET() {
  const defs = (await readDefs("views"))
    .map((d) => viewDef.safeParse(d))
    .flatMap((r) => (r.success ? [r.data] : []));
  const datasets = await listDatasets();
  return NextResponse.json({
    views: defs.map((d) => ({ def: d, dataset: datasets.find((x) => x.viewId === d.id) ?? null })),
  });
}
