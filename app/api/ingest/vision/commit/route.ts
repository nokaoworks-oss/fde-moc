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

/**
 * 非構造化取込の確定（データセット経由）。確認済みの抽出値を「1ファイル=1行」として
 * 取込データセットに蓄積し、既存のオブジェクト化パイプライン（objectify）でオントロジー化する。
 * 構造化取込と同じ一本道（取込→データセット→パイプライン→オントロジー）に揃え、
 * 来歴が常に dataset ノードを通る。業務固有の分岐はコードに持たない。
 */
export const POST = withValidation(body, async ({ object, id, fields }) => {
  const reg = await loadRegistry();
  const def = indexObjects(reg.objects)[object];
  if (!def)
    return NextResponse.json({ error: "unknown object" }, { status: 400 });

  // 列は「行ID列 _id ＋ 型のスキーマ属性」で固定（蓄積時に列がずれないようにする）。
  // 値は VARCHAR で保持し、型変換は objectify（属性型）に委ねる。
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
    // 既存の取込データセットへ蓄積 → 連鎖再計算（objectify 再実行でオントロジーへ反映）
    await appendRows(existing.id, [row]);
    await recomputeDataset(existing.id);
    return NextResponse.json({ ok: true, object, id, dataset: existing.id, datasetName, appended: true });
  }

  // 新規: データセット化 → objectify パイプラインを作成・実行（以後は連鎖再計算）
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
  await runObjectify(objDef); // 先に実行（失敗した定義を defs に残さない）
  await writePipelineDef(objDef);
  return NextResponse.json({ ok: true, object, id, dataset: meta.id, datasetName, created: true });
});
