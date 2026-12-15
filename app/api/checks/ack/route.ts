import { NextResponse } from "next/server";
import { z } from "zod";
import { loadRegistry } from "@/lib/defs/loader";
import { getObject } from "@/lib/ontology/store";
import { ack, acksFor, unack } from "@/lib/checks/acks";
import { requireObject, visibleRows } from "@/lib/accounts/context";
import { withValidation, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  checkId: z.string().min(1),
  objectId: z.string().min(1),
  note: z.string().max(500).default(""),
});

async function getRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  return NextResponse.json({ acks: [...(await acksFor(id)).values()] });
}

export const POST = withValidation(body, async (data) => {
  const reg = await loadRegistry();
  const def = reg.checks.find((c) => c.id === data.checkId);
  if (!def) return NextResponse.json({ error: "検証ルールが見つかりません" }, { status: 404 });
  const access = await requireObject(def.object);
  const found = await getObject(def.object, data.objectId);
  const obj = found && (await visibleRows(def.object, [found], access))[0];
  if (!obj) return NextResponse.json({ error: "対象が見つかりません" }, { status: 404 });
  return NextResponse.json({ ok: true, ack: await ack(def, obj.id, obj.attrs, data.note) });
});

async function deleteRoute(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const objectId = url.searchParams.get("objectId");
  if (!id || !objectId)
    return NextResponse.json({ error: "id and objectId required" }, { status: 400 });
  const def = (await loadRegistry()).checks.find((c) => c.id === id);
  if (def) {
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
