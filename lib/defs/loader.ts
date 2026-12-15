import {
  objectDef,
  pipelineDef,
  dashboardDef,
  ruleDef,
  linkDef,
  actionDef,
  flowDef,
  triggerDef,
  connectionDef,
  contourDef,
  scheduleDef,
  healthCheckDef,
  documentDef,
  lineageViewDef,
  editLockDef,
  printSettingsDef,
  checkDef,
  type ObjectDef,
  type PipelineDef,
  type ActionDef,
  type TriggerDef,
  type ConnectionDef,
  type ContourDef,
  type ScheduleDef,
  type HealthCheckDef,
  type LineageViewDef,
  type DashboardDef,
  type OntologyRegistry,
  type CheckDef,
  type EditLockDef,
} from "@/lib/ontology/schema";
import type { OntologyDiff } from "@/lib/ai/types";
import {
  readAllJson,
  readJson,
  listFiles,
  writeJsonFiles,
  removeJsonFile,
} from "@/lib/defs/store";

async function readJsonDir(sub: string): Promise<unknown[]> {
  return readAllJson(sub);
}

async function writeDef(
  sub: string,
  file: string,
  data: unknown,
  message: string,
): Promise<void> {
  await writeJsonFiles([{ sub, file, data }], message);
}

async function writeDefs(
  files: { sub: string; file: string; data: unknown }[],
  message: string,
): Promise<void> {
  await writeJsonFiles(files, message);
}

async function removeDef(sub: string, file: string, message: string): Promise<void> {
  await removeJsonFile(sub, file, message);
}

export function readDefs(sub: string): Promise<unknown[]> {
  return readJsonDir(sub);
}

export function saveDef(
  sub: string,
  file: string,
  data: unknown,
  message: string,
): Promise<void> {
  return writeDef(sub, file, data, message);
}

export function dropDef(sub: string, file: string, message: string): Promise<void> {
  return removeDef(sub, file, message);
}

export async function loadRegistry(): Promise<OntologyRegistry> {
  const [objs, pipes, dashes, rules, actions, flows, triggers, connections, contours, docs, lineages, locks, settings, checks] =
    await Promise.all([
      readJsonDir("objects"),
      readJsonDir("pipelines"),
      readJsonDir("dashboards"),
      readJsonDir("rules"),
      readJsonDir("actions"),
      readJsonDir("flows"),
      readJsonDir("triggers"),
      readJsonDir("connections"),
      readJsonDir("contours"),
      readJsonDir("documents"),
      readJsonDir("lineage"),
      readJsonDir("locks"),
      readJsonDir("settings"),
      readJsonDir("checks"),
    ]);
  return {
    objects: objs.map((o) => objectDef.parse(o)),
    pipelines: pipes.map((p) => pipelineDef.parse(p)),
    dashboards: dashes.map((d) => dashboardDef.parse(d)),
    rules: rules.map((r) => ruleDef.parse(r)),
    actions: actions.map((a) => actionDef.parse(a)),
    flows: flows.map((f) => flowDef.parse(f)),
    triggers: triggers.map((t) => triggerDef.parse(t)),
    connections: connections.map((c) => connectionDef.parse(c)),
    contours: contours.map((c) => contourDef.parse(c)),
    documents: docs.map((d) => documentDef.parse(d)),
    lineageViews: lineages.map((l) => lineageViewDef.parse(l)),
    editLocks: locks.map((l) => editLockDef.parse(l)),
    printSettings: printSettingsDef.parse(
      settings.find((x) => (x as { id?: string }).id === "print") ?? { id: "print" },
    ),
    checks: checks.map((c) => checkDef.parse(c)),
  };
}

export async function writePipelineDef(def: unknown): Promise<PipelineDef> {
  const validated = pipelineDef.parse(def);
  await writeDef(
    "pipelines",
    `${validated.id}.json`,
    validated,
    `パイプライン ${validated.id} を保存`,
  );
  return validated;
}

export async function deletePipelineDef(id: string): Promise<void> {
  await removeDef("pipelines", `${id}.json`, `パイプライン ${id} を削除`);
}

export async function readDashboard(id: string): Promise<DashboardDef> {
  try {
    return dashboardDef.parse(await readJson("dashboards", `${id}.json`));
  } catch {
    return dashboardDef.parse({ id, title: id, tiles: [] });
  }
}

export async function ensureGroup(id: string, group: string): Promise<void> {
  const cur = (await loadRegistry()).dashboards.find((d) => d.id === id);
  if (!cur || cur.group) return;
  await setDashboard({ id, group, tiles: cur.tiles });
}

export async function setDashboard(input: {
  id: string;
  title?: string;
  group?: string;
  description?: string;
  purpose?: "view" | "entry";
  entry?: unknown;
  params?: unknown[];
  tiles: unknown[];
}): Promise<void> {
  const cur = await readDashboard(input.id);
  const validated = dashboardDef.parse({
    id: input.id,
    title: input.title ?? cur.title,
    group: input.group ?? cur.group,
    description: input.description ?? cur.description,
    purpose: input.purpose ?? cur.purpose,
    entry: input.entry ?? cur.entry,
    params: input.params ?? cur.params,
    tiles: input.tiles,
  });
  await writeDef(
    "dashboards",
    `${input.id}.json`,
    validated,
    `業務アプリ「${validated.title}」を保存`,
  );
}

export async function loadEditLocks(): Promise<EditLockDef[]> {
  return (await readJsonDir("locks")).map((l) => editLockDef.parse(l));
}

export async function setEditLock(input: {
  dataset: string;
  label: string;
  locked: boolean;
}): Promise<void> {
  const id = `lock_${input.dataset}`;
  if (!input.locked) {
    await removeDef("locks", `${id}.json`, `ロックを解除: ${input.label}`);
    return;
  }
  const validated = editLockDef.parse({ id, dataset: input.dataset, label: input.label });
  await writeDef("locks", `${id}.json`, validated, `ロックを設定: ${input.label}`);
}

export async function setPrintSettings(input: {
  organization: string;
  note?: string;
}): Promise<void> {
  const validated = printSettingsDef.parse({ id: "print", ...input });
  await writeDef("settings", "print.json", validated, "帳票の見出しを更新");
}

export async function deleteObjectDef(
  type: string,
): Promise<{ ok: boolean; references: string[] }> {
  const reg = await loadRegistry();
  const refs: string[] = [];
  for (const p of reg.pipelines)
    if (p.kind === "objectify" && p.target === type) refs.push(`パイプライン「${p.label}」`);
  for (const d of reg.dashboards)
    for (const t of d.tiles) if (t.object === type) refs.push(`業務アプリ「${d.title}」`);
  for (const r of reg.rules) if (r.target === type) refs.push(`ルール「${r.label}」`);
  for (const a of reg.actions) if (a.object === type) refs.push(`アクション「${a.label}」`);
  for (const t of reg.triggers) if (t.on.object === type) refs.push(`トリガー「${t.label}」`);
  for (const o of reg.objects)
    for (const l of o.links ?? [])
      if (l.to === type && o.type !== type) refs.push(`型「${o.label}」のリンク「${l.label}」`);

  const unique = [...new Set(refs)];
  if (unique.length) return { ok: false, references: unique };
  await removeDef("objects", `${type}.json`, `オブジェクト型を削除: ${type}`);
  return { ok: true, references: [] };
}

export async function setCheck(input: unknown): Promise<CheckDef> {
  const validated = checkDef.parse(input);
  await writeDef("checks", `${validated.id}.json`, validated, `検証ルールを保存: ${validated.label}`);
  return validated;
}

export async function deleteCheck(id: string): Promise<void> {
  await removeDef("checks", `${id}.json`, `検証ルールを削除: ${id}`);
}

export async function deleteDashboard(id: string): Promise<void> {
  await removeDef("dashboards", `${id}.json`, `業務アプリ ${id} を削除`);
}

export async function readObjectDef(type: string): Promise<ObjectDef> {
  return objectDef.parse(await readJson("objects", `${type}.json`));
}

async function writeObjectDef(def: ObjectDef, message: string): Promise<void> {
  const validated = objectDef.parse(def);
  await writeDef("objects", `${validated.type}.json`, validated, message);
}

export async function createObjectDef(def: unknown): Promise<ObjectDef> {
  const validated = objectDef.parse(def);
  const files = await listFiles("objects");
  if (files.includes(`${validated.type}.json`)) {
    throw new Error(`object type "${validated.type}" already exists`);
  }
  await writeObjectDef(validated, `オブジェクト型 ${validated.type} を作成`);
  return validated;
}

export async function applyDiff(
  diff: OntologyDiff,
): Promise<{ objectType: string; added: string[] }[]> {
  const byType = new Map<string, OntologyDiff["addAttributes"]>();
  for (const a of diff.addAttributes) {
    const list = byType.get(a.objectType) ?? [];
    list.push(a);
    byType.set(a.objectType, list);
  }

  const results: { objectType: string; added: string[] }[] = [];
  for (const [type, adds] of byType) {
    const def = await readObjectDef(type);
    const existing = new Set(def.attributes.map((x) => x.name));
    const added: string[] = [];
    for (const { attribute } of adds) {
      if (existing.has(attribute.name)) continue;
      def.attributes.push(attribute);
      existing.add(attribute.name);
      added.push(attribute.name);
    }
    if (added.length)
      await writeObjectDef(def, `${type} に属性 ${added.join("・")} を追加`);
    results.push({ objectType: type, added });
  }
  return results;
}

export async function writeActionDef(def: unknown): Promise<ActionDef> {
  const validated = actionDef.parse(def);
  await writeDef("actions", `${validated.id}.json`, validated, `アクション ${validated.id} を保存`);
  return validated;
}

export async function writeTriggerDef(def: unknown): Promise<TriggerDef> {
  const validated = triggerDef.parse(def);
  await writeDef("triggers", `${validated.id}.json`, validated, `トリガー ${validated.id} を保存`);
  return validated;
}

export async function writeConnectionDef(def: unknown): Promise<ConnectionDef> {
  const validated = connectionDef.parse(def);
  await writeDef(
    "connections",
    `${validated.id}.json`,
    validated,
    `コネクション ${validated.id} を保存`,
  );
  return validated;
}

export async function deleteConnectionDef(id: string): Promise<void> {
  await removeDef("connections", `${id}.json`, `コネクション ${id} を削除`);
}

export async function writeContourDef(def: unknown): Promise<ContourDef> {
  const validated = contourDef.parse(def);
  await writeDef("contours", `${validated.id}.json`, validated, `分析ボード ${validated.id} を保存`);
  return validated;
}

export async function deleteContourDef(id: string): Promise<void> {
  await removeDef("contours", `${id}.json`, `分析ボード ${id} を削除`);
}

export async function writeHealthCheckDef(def: unknown): Promise<HealthCheckDef> {
  const validated = healthCheckDef.parse(def);
  await writeDef("health", `${validated.id}.json`, validated, `健全性チェック ${validated.id} を保存`);
  return validated;
}

export async function deleteHealthCheckDef(id: string): Promise<void> {
  await removeDef("health", `${id}.json`, `健全性チェック ${id} を削除`);
}

export async function writeScheduleDef(def: unknown): Promise<ScheduleDef> {
  const validated = scheduleDef.parse(def);
  await writeDef("schedules", `${validated.id}.json`, validated, `スケジュール ${validated.id} を保存`);
  return validated;
}

export async function deleteScheduleDef(id: string): Promise<void> {
  await removeDef("schedules", `${id}.json`, `スケジュール ${id} を削除`);
}

export async function writeLineageViewDef(def: unknown): Promise<LineageViewDef> {
  const validated = lineageViewDef.parse(def);
  await writeDef("lineage", `${validated.id}.json`, validated, `リネージビュー ${validated.id} を保存`);
  return validated;
}

export async function deleteLineageViewDef(id: string): Promise<void> {
  await removeDef("lineage", `${id}.json`, `リネージビュー ${id} を削除`);
}

export async function saveObjectDefs(defs: unknown[], message: string): Promise<ObjectDef[]> {
  const validated = defs.map((d) => objectDef.parse(d));
  await writeDefs(
    validated.map((d) => ({ sub: "objects", file: `${d.type}.json`, data: d })),
    message,
  );
  return validated;
}

export async function addLinkToObject(
  objectType: string,
  link: unknown,
): Promise<{ added: boolean }> {
  const parsed = linkDef.parse(link);
  const def = await readObjectDef(objectType);
  if (def.links.some((l) => l.name === parsed.name)) return { added: false };
  def.links.push(parsed);
  await writeObjectDef(def, `${objectType} に関係 ${parsed.name} を追加`);
  return { added: true };
}
