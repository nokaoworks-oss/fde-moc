import { z } from "zod";
import type { AppEntry, PipelineDef } from "@/lib/ontology/schema";
import { appEntry } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { ensureGroup, loadRegistry, setDashboard, writePipelineDef } from "@/lib/defs/loader";
import {
  getDatasetMeta,
  listDatasets,
  registerDataset,
  type DatasetColumn,
  type DatasetMeta,
} from "@/lib/datasets/store";
import { runObjectify } from "@/lib/pipeline/objectify";
import {
  entrySetupWarnings,
  entryTargetsOf,
  layoutFields,
  replacingConnections,
  type PlacedField,
} from "@/lib/apps/entry";

const idPattern = /^[a-z][a-z0-9_]*$/;

export const setupInput = z.object({
  appId: z.string().regex(idPattern, "英小文字で始まり、英小文字・数字・_ が使えます"),
  title: z.string().trim().min(1, "アプリ名を入力してください"),
  group: z.string().optional(),
  joinApp: z.string().optional(),
  source: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("new"), keyLabel: z.string().trim().min(1, "主キーの項目名を入力してください") }),
    z.object({ mode: z.literal("existing"), dataset: z.string().min(1) }),
  ]),
  key: appEntry.shape.key,
});
export type SetupInput = z.infer<typeof setupInput>;

type ObjectifyDef = Extract<PipelineDef, { kind: "objectify" }>;

export type SetupPlan = {
  creates: string[];
  warnings: string[];
  datasetName: string;
  columns: DatasetColumn[];
  keyColumn: string;
  targetType: string;
  fields: PlacedField[];
};

class SetupError extends Error {}
export { SetupError };

export async function planSetup(input: SetupInput): Promise<SetupPlan & { reuse: ObjectifyDef | null; existing: DatasetMeta | null }> {
  const reg = await loadRegistry();
  if (reg.dashboards.some((d) => d.id === input.appId))
    throw new SetupError(`ID「${input.appId}」の業務アプリは既にあります`);
  const all = await listDatasets();
  const creates: string[] = [];
  const warnings: string[] = [];

  let existing: DatasetMeta | null = null;
  let datasetName: string;
  let columns: DatasetColumn[];
  let keyColumn: string;

  if (input.source.mode === "new") {
    datasetName = `${input.title}（登録）`;
    if (all.some((d) => d.name === datasetName))
      throw new SetupError(`データセット「${datasetName}」は既にあります。アプリ名を変えてください`);
    keyColumn = input.source.keyLabel;
    columns = [{ name: keyColumn, type: "string" }];
    creates.push(`データセット「${datasetName}」（手入力用。主キー: ${keyColumn}）`);
  } else {
    existing = await getDatasetMeta(input.source.dataset);
    if (!existing) throw new SetupError("選んだデータセットがありません");
    if (existing.pipelineId !== undefined)
      throw new SetupError(`「${existing.name}」は計算で作られたので、入力先にできません`);
    datasetName = existing.name;
    columns = existing.columns;
    keyColumn = existing.keyColumn ?? existing.columns[0]?.name ?? "";
    if (!keyColumn) throw new SetupError("選んだデータセットに列がありません");
    warnings.push(...entrySetupWarnings(existing.name, replacingConnections(reg.connections, existing.name)));
    const others = entryTargetsOf(reg.dashboards, existing.id);
    if (others.length > 0)
      warnings.push(
        `このデータセットは、業務アプリ${others.map((a) => `「${a.title}」`).join("、")}の入力先でもあります。同じ行を複数のアプリから直せます。`,
      );
  }

  const reuse =
    existing === null
      ? null
      : (reg.pipelines.find((p): p is ObjectifyDef => p.kind === "objectify" && p.source === existing!.id) ?? null);
  let targetType: string;
  if (reuse) {
    targetType = reuse.target;
    if (reuse.idColumn !== keyColumn)
      throw new SetupError(
        `オブジェクト化「${reuse.label}」の ID 列（${reuse.idColumn}）が、主キー（${keyColumn}）と違います。登録した行をオントロジーで見つけられなくなるため、入力先にできません`,
      );
  } else {
    targetType = input.appId;
    if (indexObjects(reg.objects)[targetType])
      throw new SetupError(`型「${targetType}」は既にあります。別のアプリ ID にしてください`);
    creates.push(`オブジェクト化「${input.title} オブジェクト化」とオントロジーの型「${input.title}」`);
  }
  creates.push(`業務アプリ「${input.title}」（登録アプリ。主キー: ${input.key.mode === "auto" ? `自動採番（${input.key.prefix}＋連番）` : "入力した値"}）`);

  const fields =
    input.source.mode === "new"
      ? layoutFields([{ name: keyColumn, type: "string" }], keyColumn, input.key.mode)
      : layoutFields(columns, keyColumn, input.key.mode);
  return { creates, warnings, datasetName, columns, keyColumn, targetType, fields, reuse, existing };
}

export async function previewSetup(input: SetupInput): Promise<SetupPlan> {
  const { reuse: _r, existing: _e, ...plan } = await planSetup(input);
  void _r;
  void _e;
  return plan;
}

export async function applySetup(input: SetupInput): Promise<{ appId: string; entry: AppEntry; targetType: string }> {
  const plan = await planSetup(input);
  let datasetId: string;
  if (plan.existing) datasetId = plan.existing.id;
  else
    datasetId = (
      await registerDataset({
        name: plan.datasetName,
        columns: plan.columns,
        rows: [],
      })
    ).id;

  if (!plan.reuse) {
    const def = (await writePipelineDef({
      kind: "objectify",
      id: `pl_${input.appId}`,
      label: `${input.title} オブジェクト化`,
      source: datasetId,
      target: plan.targetType,
      targetLabel: input.title,
      idColumn: plan.keyColumn,
      map: plan.columns.map((c) => ({ attribute: c.name, column: c.name })),
      linkMap: [],
      replace: false,
    })) as ObjectifyDef;
    await runObjectify(def);
  }

  if (input.joinApp && input.group) await ensureGroup(input.joinApp, input.group);
  const entry: AppEntry = { dataset: datasetId, key: input.key };
  await setDashboard({
    id: input.appId,
    title: input.title,
    group: input.group,
    purpose: "entry",
    entry,
    tiles: plan.fields.map((f, i) => ({
      id: `w${Date.now().toString(36)}${i}`,
      title: f.title,
      viz: "field",
      object: plan.targetType,
      columns: [],
      width: f.width,
      filter: [],
      filterMatch: "all",
      sort: [],
      field: f.field,
    })),
  });
  return { appId: input.appId, entry, targetType: plan.targetType };
}
