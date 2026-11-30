import { NextResponse } from "next/server";
import { z } from "zod";
import { appendWithKey } from "@/lib/datasets/append";
import { withService } from "@/lib/api/service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({
  dataset: z.string().min(1),
  row: z.record(z.string().min(1), z.string()),
  /** 採番する列（`<prefix><連番>`）。省略すると採番しない。 */
  key: z.object({ column: z.string().min(1), prefix: z.string() }).optional(),
  /** 同じ値を 2 人に渡さない列。 */
  unique: z.array(z.string().min(1)).default([]),
});

/**
 * POST → 採番と「2 人に渡さない列」を守って 1 行足す。
 *
 * **これが別サービス化の肝**。判定と書き込みは同じトランザクションの中でないと、
 * 同時に押した 2 人が両方「空いている」と見てから両方書き込む。
 * トランザクションは DB を掴んでいるこちらでしか張れないので、
 * 外のサービスからは「確かめてから書く」ではなく **この 1 本**を呼んでもらう。
 *
 * 先に取られていた場合は 409 と、どの列で起きたかを返す
 * （呼ぶ側はその項目だけ聞き直せる。全部やり直させない）。
 */
export const POST = withService(input, async (d) => {
  const r = await appendWithKey({
    dataset: d.dataset,
    row: d.row,
    ...(d.key ? { key: d.key } : {}),
    unique: d.unique,
  });
  if (r.ok) return NextResponse.json({ ok: true, key: r.key });
  if ("taken" in r) return NextResponse.json({ taken: r.taken }, { status: 409 });
  return NextResponse.json({ error: r.error }, { status: 422 });
});
