import { NextResponse } from "next/server";
import { z } from "zod";
import { checkDef } from "@/lib/ontology/schema";
import { loadRegistry, setCheck, deleteCheck } from "@/lib/defs/loader";
import { runChecks } from "@/lib/checks/engine";
import { validateCheck } from "@/lib/checks/validate";
import { unackAll } from "@/lib/checks/acks";
import { withValidation, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 検証ルールと、その結果（当てはまったインスタンス）。 */
async function getRoute() {
  const reg = await loadRegistry();
  return NextResponse.json({ checks: reg.checks, hits: await runChecks(reg) });
}

/**
 * ルールの追加・更新。
 *
 * 参照できない属性を含むルールは保存しない。保存できてしまうと、判定は 0 件＝緑に見え、
 * 「壊れた検査」と「本当に漏れが無い」が区別できなくなる。静かに通すより、ここで断る。
 */
export const POST = withValidation(checkDef, async (data) => {
  const issues = validateCheck(data, (await loadRegistry()).objects);
  if (issues.length) return NextResponse.json({ error: issues.join(" / ") }, { status: 400 });
  return NextResponse.json({ ok: true, check: await setCheck(data) });
});

/** ルールの削除（?id=）。 */
async function deleteRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await deleteCheck(id);
  await unackAll(id); // ルールが消えたら確認の記録も残さない（孤児を作らない）
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);

export const DELETE = withRoute(deleteRoute);
