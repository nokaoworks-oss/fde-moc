import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { materializeStatuses } from "@/lib/datasets/materialize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 確定（書き戻し）の整合状態。
 * 業務アプリ側で「確定済みの数字が古くなっていないか」を出すために使う。
 */
export async function GET() {
  const reg = await loadRegistry();
  return NextResponse.json({ materializations: await materializeStatuses(reg) });
}
