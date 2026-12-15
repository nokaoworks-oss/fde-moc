import { NextResponse } from "next/server";
import { z } from "zod";
import { createObjectDef } from "@/lib/defs/loader";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { deleteObjectDef } from "@/lib/defs/loader";
import { deleteObjectsOfType } from "@/lib/ontology/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  type: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().min(1),
  icon: z.string().optional(),
  titleAttribute: z.string().optional(),
});

export const POST = withValidation(body, async (data) => {
  try {
    const created = await createObjectDef({
      ...data,
      attributes: [],
      links: [],
    });
    return NextResponse.json({ ok: true, type: created.type });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "failed" },
      { status: 409 },
    );
  }
});

async function deleteRoute(req: Request) {
  const type = new URL(req.url).searchParams.get("type");
  if (!type) return NextResponse.json({ error: "type required" }, { status: 400 });
  const r = await deleteObjectDef(type);
  if (!r.ok)
    return NextResponse.json(
      {
        error: "この型を参照している定義が残っています。先にそちらを削除してください",
        references: r.references,
      },
      { status: 409 },
    );
  const removed = await deleteObjectsOfType(type);
  return NextResponse.json({ ok: true, removedInstances: removed });
}

export const DELETE = withRoute(deleteRoute);
