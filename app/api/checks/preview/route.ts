import { NextResponse } from "next/server";
import { checkDef } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import { runOne } from "@/lib/checks/engine";
import { validateCheck } from "@/lib/checks/validate";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withValidation(checkDef, async (data) => {
  const reg = await loadRegistry();
  const issues = validateCheck(data, reg.objects);
  if (issues.length) return NextResponse.json({ error: issues.join(" / ") }, { status: 400 });
  const hit = await runOne(data, reg);
  return NextResponse.json({ count: hit?.count ?? 0, examples: hit?.examples ?? [] });
});
