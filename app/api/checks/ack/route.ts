import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { getObject } from "@/lib/ontology/store";
import { ack, acksFor, unack } from "@/lib/checks/acks";
import { requireObject, visibleRows } from "@/lib/accounts/context";
import { withValidation, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 検証の警告を「確認した」と記録する／取り消す。
 *
 * 直すのではなく、直さないという判断を残す入口。確認は「そのときの値」に
 * 結びつくので、値が変われば警告はまた出る（lib/checks/acks.ts）。
 */

const body = z.object({
  checkId: z.string().min(1),
  objectId: z.string().min(1),
  note: z.string().max(500).default(""),
});

/** 指定ルールの確認済み一覧（?id=）。 */
async function getRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  return NextResponse.json({ acks: [...(await acksFor(id)).values()] });
}

export const POST = withValidation(body, async (data) => {
  const reg = await loadRegistry();
  const def = reg.checks.find((c) => c.id === data.checkId);
  if (!def) return NextResponse.json({ error: "検証ルールが見つかりません" }, { status: 404 });
  // 読めない型・見えない行は確認済みにできない（issue 管理から業務の担当者も押すので、
  // 「確認した」の記録で、見えない行の存在を確かめられないようにする）
  const access = await requireObject(def.object);
  const found = await getObject(def.object, data.objectId);
  const obj = found && (await visibleRows(def.object, [found], access))[0];
  if (!obj) return NextResponse.json({ error: "対象が見つかりません" }, { status: 404 });
  return NextResponse.json({ ok: true, ack: await ack(def, obj.id, obj.attrs, data.note) });
});

/** 確認の取り消し（?id=ルール&objectId=対象）。 */
async function deleteRoute(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const objectId = url.searchParams.get("objectId");
  if (!id || !objectId)
    return NextResponse.json({ error: "id and objectId required" }, { status: 400 });
  const def = (await loadRegistry()).checks.find((c) => c.id === id);
  if (def) {
    // 付けるときと同じ関門（見えない行の確認済みは外せない）
    const access = await requireObject(def.object);
    const found = await getObject(def.object, objectId);
    if (!found || (await visibleRows(def.object, [found], access)).length === 0)
      return NextResponse.json({ error: "対象が見つかりません" }, { status: 404 });
  }
  await unack(id, objectId);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);

export const DELETE = withRoute(deleteRoute);
