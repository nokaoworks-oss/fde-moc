import { NextResponse } from "next/server";
import { z } from "zod";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { loadRegistry, setEditLock } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute() {
  return NextResponse.json({ locks: (await loadRegistry()).editLocks });
}

const body = z.object({
  dataset: z.string().min(1),
  label: z.string().min(1),
  locked: z.boolean(),
});

export const POST = withValidation(body, async (data) => {
  const meta = await getDatasetMeta(data.dataset);
  if (!meta) return NextResponse.json({ error: "データセットがありません" }, { status: 404 });
  if (meta.pipelineId !== undefined)
    return NextResponse.json(
      { error: "派生データセットはロックできません（元の取込元データセットをロックしてください）" },
      { status: 400 },
    );
  await setEditLock(data);
  return NextResponse.json({ ok: true });
});

export const GET = withRoute(getRoute);
