import { NextResponse } from "next/server";
import { z } from "zod";
import { distinctOptions } from "@/lib/datasets/store";
import { condition } from "@/lib/ontology/schema";
import { withService } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({
  dataset: z.string().min(1),
  column: z.string().min(1),
  where: z.array(condition).default([]),
});

/**
 * POST → 1 列の値を重複なしで取り出す（条件つき）。
 *
 * 一斉送信の宛先と、「1 人 1 回」の判定に使う。重複は SQL 側で畳むので、
 * 外のサービスが全行を受け取って数える必要がない
 * （台帳が育つほど重くなるうえ、業務データを丸ごと外へ出すことになる）。
 */
export const POST = withService(input, async (d) => {
  const rows = await distinctOptions(d.dataset, d.column, d.column, d.where);
  return NextResponse.json({ values: rows.map((r) => r.value) });
});
