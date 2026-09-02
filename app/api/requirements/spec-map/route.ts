import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation } from "@/lib/api/with-validation";
import { loadRegistry } from "@/lib/defs/loader";
import { buildSpecMap } from "@/lib/mindmap/spec-map";
import { createMap, editorUrl } from "@/lib/mindmap/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ title: z.string().min(1).max(200) });

/**
 * 今の定義を要件マップ側に「仕様の図」として作る。
 *
 * 常に **新しいマップ**として作る。ヒアリングのマップに書き戻すと、
 * 顧客が言ったこととこちらが決めたことの区別が消える。
 * 送るのは定義（型名・属性名・関係）だけ ―― 実データは buildSpecMap の引数に無い。
 */
export const POST = withValidation(body, async ({ title }) => {
  const reg = await loadRegistry();
  if (reg.objects.length === 0)
    return NextResponse.json({ error: "まだ型がありません" }, { status: 422 });
  const doc = buildSpecMap(reg.objects, title);
  const { id } = await createMap(title, doc);
  return NextResponse.json({ ok: true, id, url: editorUrl(id) });
});
