import { z } from "zod";
import type { AppEntry, PipelineDef } from "@/lib/ontology/schema";
import { appEntry } from "@/lib/ontology/schema";
import { indexObjects } from "@/lib/ontology/schema";
import { loadRegistry, setDashboard, writePipelineDef } from "@/lib/defs/loader";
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

/**
 * 登録アプリの作成（登録先の用意）。server 専用。
 *
 * 登録先は 2 通り:
 * - **新しく作る**: 手入力のデータセット（主キー列だけ）と、オントロジーへ反映する
 *   オブジェクト化パイプラインを作る。項目はあとから足せる（足すと列が増える）。
 * - **既存のデータセットを選ぶ**: 列を項目として自動で並べる。オブジェクト化が無ければ作る。
 *
 * 作るものは定義（`defs/`）とデータセットの追加で、**実行の前に一覧を人に見せる**
 * （`plan` は何も書かない。`apply` を呼ぶのは、その一覧を見たうえでの確認のあと）。
 */

const idPattern = /^[a-z][a-z0-9_]*$/;

export const setupInput = z.object({
  appId: z.string().regex(idPattern, "英小文字で始まり、英小文字・数字・_ が使えます"),
  title: z.string().trim().min(1, "アプリ名を入力してください"),
  source: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("new"), keyLabel: z.string().trim().min(1, "主キーの項目名を入力してください") }),
    z.object({ mode: z.literal("existing"), dataset: z.string().min(1) }),
  ]),
  key: appEntry.shape.key,
});
export type SetupInput = z.infer<typeof setupInput>;

type ObjectifyDef = Extract<PipelineDef, { kind: "objectify" }>;

export type SetupPlan = {
  /** これから作られるもの（人が読む一覧）。 */
  creates: string[];
  /** 続けてよいか、人が決める注意。 */
  warnings: string[];
  /** 入力先のデータセット（新規は作成後に決まるので名前だけ）。 */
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
    // 全置換の取込が繋がっていると、取込のたびに登録した行が消える。止めずに、人に見せる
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

/** 画面に返すのは作る一覧と注意だけ（内部の定義は返さない）。 */
export async function previewSetup(input: SetupInput): Promise<SetupPlan> {
  const { reuse: _r, existing: _e, ...plan } = await planSetup(input);
  void _r;
  void _e;
  return plan;
}

export async function applySetup(input: SetupInput): Promise<{ appId: string; entry: AppEntry; targetType: string }> {
  const plan = await planSetup(input); // 作る前に、もう一度すべて検証する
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

  // オブジェクト化（無ければ作る）。すべての列を同名の属性に写す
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

  const entry: AppEntry = { dataset: datasetId, key: input.key };
  await setDashboard({
    id: input.appId,
    title: input.title,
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
