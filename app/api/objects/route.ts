import { NextResponse } from "next/server";
import { getObjects, upsertObject, getObject } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { applyRules } from "@/lib/rules/engine";
import { fireInstanceTriggers } from "@/lib/triggers/engine";
import { withRoute } from "@/lib/api/with-validation";
import { requireObject, visibleRows } from "@/lib/accounts/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type");
  if (!type) return NextResponse.json({ error: "type required" }, { status: 400 });

  const raw = sp.get("limit");
  const limit = raw === null ? null : Number(raw);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1))
    return NextResponse.json({ error: "limit must be a positive integer" }, { status: 400 });

  const access = await requireObject(type);
  const visible = await visibleRows(type, await getObjects(type), access);
  const objects = limit === null ? visible : visible.slice(0, limit);
  return NextResponse.json({ objects, total: visible.length });
}

async function postRoute(req: Request) {
  const { type, id, key, value } = await req.json();
  if (!type || !id || !key) {
    return NextResponse.json({ error: "type,id,key required" }, { status: 400 });
  }
  const access = await requireObject(type);
  const obj = await getObject(type, id);
  if (!obj) return NextResponse.json({ error: "not found" }, { status: 404 });
  if ((await visibleRows(type, [obj], access)).length === 0)
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const prev = { ...obj.attrs };
  obj.attrs[key] = value;
  await upsertObject(type, id, obj.attrs);

  const reg = await loadRegistry();
  const recomputed = await applyRules(reg.rules);
  const after = (await getObject(type, id))?.attrs ?? obj.attrs;
  const fired = await fireInstanceTriggers(reg, "object.changed", type, id, after, prev);
  return NextResponse.json({ ok: true, recomputed, fired });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
