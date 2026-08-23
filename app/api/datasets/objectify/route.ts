import { NextResponse } from "next/server";
import { generateId } from "@/lib/utils";
import { z } from "zod";
import { writePipelineDef } from "@/lib/defs/loader";
import { runObjectify, type ObjectifyDef } from "@/lib/pipeline/objectify";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  label: z.string().min(1), // パイプライン名
  source: z.string().min(1),
  target: z.string().regex(/^[a-z][a-z0-9_]*$/),
  targetLabel: z.string().optional(),
  idColumn: z.string().min(1),
  map: z
    .array(
      z.object({
        attribute: z.string().min(1),
        column: z.string().min(1),
        label: z.string().min(1).optional(), // 属性の表示名（省略時は列名）
      }),
    )
    .min(1),
  replace: z.boolean().optional(), // 元データから消えた行のインスタンスも削除する
  linkMap: z
    .array(z.object({ link: z.string().min(1), column: z.string().min(1) }))
    .default([]),
});

/**
 * オブジェクト化パイプラインの作成＋初回実行。
 * 定義は defs/pipelines に保存され（Gitの真実）、以後は元データ更新時に連鎖再実行される。
 */
export const POST = withValidation(body, async (data) => {
  const id = generateId("pl_");
  const def: ObjectifyDef = { kind: "objectify", id, replace: false, ...data };
  const result = await runObjectify(def); // 先に実行（失敗した定義を defs に残さない）
  await writePipelineDef(def);
  return NextResponse.json({ ok: true, pipelineId: id, ...result });
});
