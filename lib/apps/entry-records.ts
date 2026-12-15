import type { AppEntry, DashboardDef, PipelineDef } from "@/lib/ontology/schema";
import { loadRegistry } from "@/lib/defs/loader";
import {
  appendRows,
  findRowByKey,
  getDatasetMeta,
  updateRow,
  type DatasetMeta,
} from "@/lib/datasets/store";
import { appendWithKey } from "@/lib/datasets/append";
import { listChanges } from "@/lib/datasets/history";
import { recomputeDataset } from "@/lib/datasets/transform";
import { revisionOf } from "@/lib/datasets/revision";
import { getObject } from "@/lib/ontology/store";
import { currentAccess, visibleRows } from "@/lib/accounts/context";
import { canOpenDashboard, type Access } from "@/lib/accounts/scope";
import { NotEntitledError } from "@/lib/auth/session";
import {
  bindsAttribute,
  normalizeEntryValues,
  parseFiles,
  type EntryFieldSpec,
} from "@/lib/dashboard/fields";
import { deriveMeta, IMPORT_KEY, type EntryMeta } from "@/lib/apps/entry";
import { existingFileIds } from "@/lib/ontology/records";

export class EntryError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errors?: Record<string, string>,
  ) {
    super(message);
    this.name = "EntryError";
  }
}

type ObjectifyDef = Extract<PipelineDef, { kind: "objectify" }>;

export type EntryContext = {
  def: DashboardDef;
  entry: AppEntry;
  dataset: DatasetMeta;
  keyColumn: string;
  fields: EntryFieldSpec[];
  objectify: ObjectifyDef | null;
};

export async function loadEntryContext(appId: string, access: Access): Promise<EntryContext> {
  const reg = await loadRegistry();
  const def = reg.dashboards.find((d) => d.id === appId);
  if (!def) throw new EntryError("業務アプリが見つかりません", 404);
  if (!canOpenDashboard(access, appId))
    throw new NotEntitledError("この業務アプリを開く権限がありません");
  if (def.purpose !== "entry" || !def.entry)
    throw new EntryError("この業務アプリは登録アプリではありません", 400);
  const dataset = await getDatasetMeta(def.entry.dataset);
  if (!dataset) throw new EntryError("入力先のデータセットがありません", 404);
  if (dataset.pipelineId !== undefined)
    throw new EntryError(`「${dataset.name}」は計算で作られたので書き込めません`, 400);
  const keyColumn = dataset.keyColumn ?? dataset.columns[0]?.name;
  if (!keyColumn) throw new EntryError("入力先に列がありません", 400);

  const fields: EntryFieldSpec[] = [];
  for (const t of def.tiles)
    if (t.viz === "field" && t.field?.column && bindsAttribute(t.field.kind))
      fields.push({
        column: t.field.column,
        kind: t.field.kind,
        options: t.field.options,
        required: t.field.required,
      });
  const objectify =
    reg.pipelines.find(
      (p): p is ObjectifyDef => p.kind === "objectify" && p.source === def.entry!.dataset,
    ) ?? null;
  return { def, entry: def.entry, dataset, keyColumn, fields, objectify };
}

function valuesOf(ctx: EntryContext, row: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(ctx.dataset.columns.map((c) => [c.name, String(row[c.name] ?? "")]));
}

function attrsOf(ctx: EntryContext, values: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries((ctx.objectify?.map ?? []).map((m) => [m.attribute, values[m.column] ?? ""]));
}

async function canSeeRow(
  ctx: EntryContext,
  access: Access,
  values: Record<string, string>,
): Promise<boolean> {
  if (access.role === "admin") return true;
  if (!ctx.objectify) return false;
  return (await visibleRows(ctx.objectify.target, [{ attrs: attrsOf(ctx, values) }], access)).length > 0;
}

export type EntryRecord = {
  key: string;
  values: Record<string, string>;
  revision: string;
  meta: EntryMeta | null;
};

export async function getEntryRecord(appId: string, key: string): Promise<EntryRecord> {
  const access = await currentAccess();
  const ctx = await loadEntryContext(appId, access);
  const row = await findRowByKey(ctx.dataset.id, ctx.keyColumn, key);
  if (!row) throw new EntryError("記録が見つかりません", 404);
  const values = valuesOf(ctx, row);
  if (!(await canSeeRow(ctx, access, values))) throw new EntryError("記録が見つかりません", 404);
  const names = ctx.dataset.columns.map((c) => c.name);
  const [mine, imports] = await Promise.all([
    listChanges({ datasetId: ctx.dataset.id, key: String(row[ctx.keyColumn] ?? "").trim(), limit: 2000 }),
    listChanges({ datasetId: ctx.dataset.id, key: IMPORT_KEY, limit: 50 }),
  ]);
  const changes = [...mine, ...imports].sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1));
  return {
    key: String(row[ctx.keyColumn] ?? "").trim(),
    values,
    revision: revisionOf([row], names),
    meta: deriveMeta(changes, String(row[ctx.keyColumn] ?? "").trim()),
  };
}

export async function saveEntryRecord(input: {
  appId: string;
  key?: string;
  values: Record<string, string>;
  baseRevision?: string;
}): Promise<{ key: string; created: boolean; warning?: string }> {
  const access = await currentAccess();
  const ctx = await loadEntryContext(input.appId, access);
  const update = input.key !== undefined;

  const values = { ...input.values };
  if (update && ctx.keyColumn in values) {
    if (String(values[ctx.keyColumn]).trim() !== input.key!.trim())
      throw new EntryError(`主キー「${ctx.keyColumn}」は変更できません`, 400, {
        [ctx.keyColumn]: "主キーは変更できません",
      });
    delete values[ctx.keyColumn];
  }

  const { set, clear, errors } = normalizeEntryValues(ctx.dataset.columns, ctx.fields, values, update);
  for (const [col, v] of Object.entries(set)) {
    if (ctx.fields.find((f) => f.column === col)?.kind !== "file") continue;
    const refs = parseFiles(v);
    if (refs.length === 0 && v !== "") errors[col] = "添付ファイルの形が正しくありません";
    else if (refs.length > 0) {
      const have = await existingFileIds(refs.map((r) => r.id));
      if (refs.some((r) => !have.has(r.id))) errors[col] = "添付ファイルが見つかりません";
    }
  }
  if (Object.keys(errors).length > 0) throw new EntryError("入力に誤りがあります", 400, errors);
  if (!update && Object.keys(set).length === 0)
    throw new EntryError("入力された項目がありません。入力してから登録してください", 400);

  let key: string;
  if (update) {
    const row = await findRowByKey(ctx.dataset.id, ctx.keyColumn, input.key!);
    if (!row) throw new EntryError("記録が見つかりません", 404);
    const current = valuesOf(ctx, row);
    if (!(await canSeeRow(ctx, access, current))) throw new EntryError("記録が見つかりません", 404);
    const next = { ...current, ...set };
    for (const c of clear) next[c] = "";
    if (!(await canSeeRow(ctx, access, next)))
      throw new EntryError("この内容では、あなたの権限では見えない記録になります", 403);
    const patch: Record<string, unknown> = { ...set };
    for (const c of clear) patch[c] = "";
    const r = await updateRow(ctx.dataset.id, Number(row.__rowid), patch, input.baseRevision);
    if (!r.ok) throw new EntryError(r.error ?? "保存できませんでした", 400);
    key = input.key!.trim();
  } else {
    const next: Record<string, string> = Object.fromEntries(ctx.dataset.columns.map((c) => [c.name, ""]));
    Object.assign(next, set);
    if (ctx.entry.key.mode === "column") {
      const k = (set[ctx.keyColumn] ?? "").trim();
      if (!k) throw new EntryError("主キーを入力してください", 400, { [ctx.keyColumn]: "必須です" });
      key = k;
      if (!(await canSeeRow(ctx, access, next)))
        throw new EntryError("この内容では、あなたの権限では見えない記録になります", 403);
      await appendRows(ctx.dataset.id, [next]);
    } else {
      if (!(await canSeeRow(ctx, access, next)))
        throw new EntryError("この内容では、あなたの権限では見えない記録になります", 403);
      const r = await appendWithKey({
        dataset: ctx.dataset.id,
        row: Object.fromEntries(Object.entries(next).filter(([c]) => c !== ctx.keyColumn)),
        key: { column: ctx.keyColumn, prefix: ctx.entry.key.prefix },
      });
      if (!r.ok) throw new EntryError("taken" in r ? `${r.taken} は先に取られました` : r.error, 409);
      key = r.key ?? "";
    }
  }
  let warning: string | undefined;
  try {
    await recomputeDataset(ctx.dataset.id);
  } catch (e) {
    warning = `下流のデータセットの再計算に失敗しました（${e instanceof Error ? e.message : "原因不明"}）。取込・加工の画面で原因を確認してください`;
  }
  if (ctx.objectify && !(await getObject(ctx.objectify.target, key)))
    throw new EntryError("登録しましたが、オントロジーに反映されませんでした。オブジェクト化の設定を確認してください", 500);
  return { key, created: !update, ...(warning ? { warning } : {}) };
}
