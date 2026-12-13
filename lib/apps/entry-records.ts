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

/**
 * 登録アプリの記録の読み書き（server 専用）。
 *
 * **書き込み先は、アプリの定義が決める。** リクエストが持つのはアプリ ID と値だけで、
 * データセットや列は受けない。入力してよいと配られた人が、任意のデータセットに書けては困る。
 * 書いてよいのも、アプリに入力欄として置かれた列だけ。
 *
 * 書き込みはデータセットへ（履歴・締め・重複検査・後勝ち防止がそこに揃っている）。
 * オントロジーへは、そのあとの連鎖再計算（オブジェクト化）が反映する。
 *
 * **見えない行は読ませも書かせもしない。** データセットには行の権限が無いので、
 * オントロジー側の行の関門（`visibleRows`）を通す。
 */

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
  /** 入力先をオントロジーへ反映するパイプライン（行の権限の判定に使う）。 */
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

/** 行の値（列 → 文字列）。付随の行番号は含めない。 */
function valuesOf(ctx: EntryContext, row: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(ctx.dataset.columns.map((c) => [c.name, String(row[c.name] ?? "")]));
}

/** この行をオントロジーに写したときの属性（行の権限の判定用）。 */
function attrsOf(ctx: EntryContext, values: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries((ctx.objectify?.map ?? []).map((m) => [m.attribute, values[m.column] ?? ""]));
}

/**
 * 見えてよい行か。オントロジーへ反映する経路が無い入力先は、行の権限を判定できないので
 * 管理者にしか読み書きさせない（判定できないものを通さない）。
 */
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
  /** 読んだときの姿。訂正の保存に添えて、先を越されていたら止める。 */
  revision: string;
  meta: EntryMeta | null;
};

export async function getEntryRecord(appId: string, key: string): Promise<EntryRecord> {
  const access = await currentAccess();
  const ctx = await loadEntryContext(appId, access);
  const row = await findRowByKey(ctx.dataset.id, ctx.keyColumn, key);
  if (!row) throw new EntryError("記録が見つかりません", 404);
  const values = valuesOf(ctx, row);
  // 見えない行は「無い」と答える（あることも教えない）
  if (!(await canSeeRow(ctx, access, values))) throw new EntryError("記録が見つかりません", 404);
  const names = ctx.dataset.columns.map((c) => c.name);
  // 行ごとの履歴と、取込（全行）の要約。新しい順に並べ直して来歴を導く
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
}): Promise<{ key: string; created: boolean }> {
  const access = await currentAccess();
  const ctx = await loadEntryContext(input.appId, access);
  const update = input.key !== undefined;

  // 主キーは訂正で変えない（別の行にすり替わると履歴が追えなくなる）
  const values = { ...input.values };
  if (update && ctx.keyColumn in values) {
    if (String(values[ctx.keyColumn]).trim() !== input.key!.trim())
      throw new EntryError(`主キー「${ctx.keyColumn}」は変更できません`, 400, {
        [ctx.keyColumn]: "主キーは変更できません",
      });
    delete values[ctx.keyColumn];
  }

  const { set, clear, errors } = normalizeEntryValues(ctx.dataset.columns, ctx.fields, values, update);
  // 添付ファイルは、実在するものだけ（存在しないファイルを指す記録を作らない）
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
      await appendRows(ctx.dataset.id, [next]); // 重複は DuplicateKeyError（呼び出し側が 409 に写す）
    } else {
      // 採番は書き込みと同じ取引の中で行う（同時に押した 2 人に同じ番号を渡さない）。
      // 行の権限は番号に依らないので、採番の前に見ておける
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
  // 下流（オブジェクト化 → オントロジー → 業務アプリ）まで連鎖して反映する
  await recomputeDataset(ctx.dataset.id);
  // 登録した行が、オントロジーに出ていること（出ていなければ、反映の経路が壊れている）
  if (ctx.objectify && !(await getObject(ctx.objectify.target, key)))
    throw new EntryError("登録しましたが、オントロジーに反映されませんでした。オブジェクト化の設定を確認してください", 500);
  return { key, created: !update };
}
