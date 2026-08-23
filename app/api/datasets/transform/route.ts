import { NextResponse } from "next/server";
import { z } from "zod";
import { transformSpec, previewTransform, saveTransform } from "@/lib/datasets/transform";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  spec: transformSpec,
  name: z.string().optional(), // 指定時は保存、未指定はプレビュー
});

/**
 * データセット変換（加工/結合/ユニオン）。
 * name 無し → 結果をプレビュー（保存しない）。name あり → 新データセットとして保存。
 */
export const POST = withValidation(body, async ({ spec, name }) => {
  if (name && name.trim()) {
    const dataset = await saveTransform(spec, name.trim());
    return NextResponse.json({ ok: true, dataset });
  }
  return NextResponse.json(await previewTransform(spec));
});
