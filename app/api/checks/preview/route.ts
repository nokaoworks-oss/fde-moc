import { NextResponse } from "next/server";
import { checkDef } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { runOne } from "@/lib/checks/engine";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ルールを保存せずに試す（何件当てはまるかの下見）。
 *
 * 検証ルールは「見つけても自動で直さない」ので、当てはまり過ぎるルールを保存すると
 * 画面に消せない警告が積み上がるだけになる。保存する前に件数と例を見せる。
 */
export const POST = withValidation(checkDef, async (data) => {
  const hit = await runOne(data, await loadRegistry());
  return NextResponse.json({ count: hit?.count ?? 0, examples: hit?.examples ?? [] });
});
