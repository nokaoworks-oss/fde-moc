import { NextResponse } from "next/server";
import { z } from "zod";
import { distinctOptions } from "@/lib/datasets/store";
import { condition } from "@/lib/ontology/schema";
import { withService } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({
  dataset: z.string().min(1),
  valueColumn: z.string().min(1),
  labelColumn: z.string().min(1),
  where: z.array(condition).default([]),
});

/**
 * POST → マスタから選択肢（値・表示名）を引く。
 *
 * 絞り込みは画面の絞り込み・検証ルールと同じ `condition` で書く。
 * 外のサービス専用の語彙を作ると、「こちらでは書ける条件が向こうでは書けない」穴が空く。
 */
export const POST = withService(input, async (d) => {
  const choices = await distinctOptions(d.dataset, d.valueColumn, d.labelColumn, d.where);
  return NextResponse.json({ choices });
});
