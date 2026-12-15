import { NextResponse } from "next/server";
import { generateId } from "@/lib/utils";
import { z } from "zod";
import { loadRegistry, writePipelineDef } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { listDatasets, registerDataset, appendRows } from "@/lib/datasets/store";
import { recomputeDataset } from "@/lib/datasets/transform";
import { runObjectify, type ObjectifyDef } from "@/lib/pipeline/objectify";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  object: z.string().min(1),
  id: z.string().min(1),
  fields: z.array(
    z.object({
      attribute: z.string(),
      value: z.union([z.string(), z.number(), z.boolean()]),
    }),
  ),
});

export const POST = withValidation(body, async ({ object, id, fields }) => {
  const reg = await loadRegistry();
  const def = indexObjects(reg.objects)[object];
  if (!def)
    return NextResponse.json({ error: "unknown object" }, { status: 400 });

  const valueOf = new Map(fields.map((f) => [f.attribute, f.value]));
  const row: Record<string, unknown> = { _id: id };
  for (const a of def.attributes) {
    const v = valueOf.get(a.name);
    row[a.name] = v === undefined || v === null ? "" : String(v);
  }

  const datasetName = `${def.label} 非構造化取込`;
  const existing = (await listDatasets()).find(
    (d) => d.name === datasetName && d.pipelineId === undefined,
  );

  if (existing) {
    await appendRows(existing.id, [row]);
    await recomputeDataset(existing.id);
    return NextResponse.json({ ok: true, object, id, dataset: existing.id, datasetName, appended: true });
  }

  const columns = [
    { name: "_id", type: "string" as const },
    ...def.attributes.map((a) => ({ name: a.name, type: a.type })),
  ];
  const meta = await registerDataset({ name: datasetName, columns, rows: [row] });
  const objDef: ObjectifyDef = {
    kind: "objectify",
    id: generateId("pl_"),
    label: `${def.label} オブジェクト化`,
    source: meta.id,
    target: object,
    targetLabel: def.label,
    idColumn: "_id",
    map: def.attributes.map((a) => ({ attribute: a.name, column: a.name })),
    linkMap: [],
        replace: false,
  };
  await runObjectify(objDef);
  await writePipelineDef(objDef);
  return NextResponse.json({ ok: true, object, id, dataset: meta.id, datasetName, created: true });
});
