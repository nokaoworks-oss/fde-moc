import { NextResponse } from "next/server";
import { withValidation } from "@/lib/api/with-validation";
import { requirementImport, applyRequirementImport } from "@/lib/mindmap/apply";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 人が確認した下書きを、定義と課題に書き込む（＝確定）。 */
export const POST = withValidation(requirementImport, async (input) => {
  return NextResponse.json({ ok: true, result: await applyRequirementImport(input) });
});
