import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { materializeStatuses } from "@/lib/datasets/materialize";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 確定（書き戻し）の整合状態。
 * 業務アプリ側で「確定済みの数字が古くなっていないか」を出すために使う。
 */
async function getRoute() {
  const reg = await loadRegistry();
  return NextResponse.json({ materializations: await materializeStatuses(reg) });
}

export const GET = withRoute(getRoute);
