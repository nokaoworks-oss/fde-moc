import { promises as fs } from "fs";
import path from "path";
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
  documentDef,
  lineageViewDef,
  editLockDef,
  printSettingsDef,
  requirementMappingDef,
  checkDef,
  type ObjectDef,
  type PipelineDef,
  type ActionDef,
  type TriggerDef,
  type ConnectionDef,
  type ContourDef,
  type LineageViewDef,
  type DashboardDef,
  type OntologyRegistry,
  type CheckDef,
  type EditLockDef,
} from "@/lib/ontology/schema";
import type { OntologyDiff } from "@/lib/ai/types";
import { defsDir, commitDefs } from "@/lib/branches/git";

/**
 * defs/ ディレクトリ（Git で版管理する「唯一の真実」）を読み込み、
 * Zod で検証してレジストリを返す。検証エラーは即座に投げる（CI の土台）。
 * fs を使うため server 専用。Route Handler / Server Component からのみ import すること。
 *
 * 読み書き先は現在ブランチで決まる（main はプロジェクトの defs/、他はブランチの
 * 作業ツリー）。ここが定義側ブランチ分離の唯一のチョークポイントなので、呼び出し側は
 * ブランチを意識しない。書込は毎回コミットして「誰がいつ何を変えたか」を残す。
 */

async function readJsonDir(sub: string): Promise<unknown[]> {
  const dir = path.join(await defsDir(), sub);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const jsons = files.filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    jsons.map(async (f) =>
      JSON.parse(await fs.readFile(path.join(dir, f), "utf8")),
    ),
  );
}

/** 定義ファイルを1つ書いてコミットする（全ての書込経路はここを通す）。 */
/**
 * 置き場（defs/<sub>/<file>）を決める。**定義に触る読み書きは全てここを通す。**
 *
 * file には定義の id や型名がそのまま入る（`${id}.json`）ので、**要求の本文から
 * 来た文字列**である。作業空間の分離は物理パスだけで行っているため、ここを
 * 抜けられると分離が無くなる ―― 実際 `id` に `../../../<他の作業空間>/defs/connections/x`
 * を入れて、他社の defs に「全行を外へ送る接続」を置けた。
 *
 * 確かめるのは「区切り文字を含まない .json である」ことと、解決後のパスが
 * defs/<sub>/ の下にあることの二重。**文字種は縛らない** ―― id にはデータセット名が
 * そのまま入る経路があり（締めの `lock_<データセット名>`）、日本語の名前が通らなくなる。
 * 外に出られないことは下の 2 行が保証するので、縛りは要らない。
 * `lib/repository/tree.ts` の `readDefFile` と同じ作法。
 */
async function defPath(sub: string, file: string): Promise<{ dir: string; abs: string }> {
  const root = await defsDir();
  const dir = path.resolve(root, sub);
  const abs = path.resolve(dir, file);
  const sane = (s: string) => s.length > 0 && !/[\\/]/.test(s);
  const ok =
    sane(sub) &&
    sane(file) &&
    file.endsWith(".json") &&
    file !== ".json" &&
    dir.startsWith(root + path.sep) &&
    abs.startsWith(dir + path.sep);
  if (!ok) throw new Error(`定義の名前に使えない文字があります: ${file}`);
  return { dir, abs };
}

async function writeDef(
  sub: string,
  file: string,
  data: unknown,
  message: string,
): Promise<void> {
  const { dir, abs } = await defPath(sub, file);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(abs, JSON.stringify(data, null, 2) + "\n", "utf8");
  await commitDefs(message);
}

/**
 * 複数の定義ファイルを書いて **1 回だけ**コミットする。
 * 1 度の取込で 10 個の型を作ると 10 個のコミットになり、履歴から
 * 「この取込で何が入ったか」が読めなくなるため。
 */
async function writeDefs(
  files: { sub: string; file: string; data: unknown }[],
  message: string,
): Promise<void> {
  for (const f of files) {
    const { dir, abs } = await defPath(f.sub, f.file);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      abs,
      JSON.stringify(f.data, null, 2) + "\n",
      "utf8",
    );
  }
  await commitDefs(message);
}

/** 定義ファイルを1つ消してコミットする（無ければ何もしない）。 */
async function removeDef(sub: string, file: string, message: string): Promise<void> {
  const { abs } = await defPath(sub, file);
  try {
    await fs.unlink(abs);
  } catch {
    return; // 無ければコミットもしない
  }
  await commitDefs(message);
}

/**
 * 機能モジュール（LINE 窓口など）が、自分の宣言を defs/ に置くための共通の口。
 *
 * 置き場（ブランチごとの worktree）と Git へのコミットはここが唯一の実装で、
 * 用途特化の機能もそこは借りる ―― 宣言が Git の唯一の真実であることは
 * 基盤の約束なので、機能ごとに別の保存方法を持たせない。
 *
 * ただし**何を宣言できるか（スキーマ）は借りない**。
 * 用途固有の型を基盤のレジストリに足すと、基盤がドメインを知ってしまう。
 * 自分のスキーマは自分のモジュールに置き、読み込みもそこで行うこと
 * （例: `lib/line/defs.ts`）。
 *
 * なお `export { readJsonDir as readDefs }` のような**別名の再エクスポートは使わない**。
 * テスト（vite）では通るのに、実行時（Turbopack）に解決されず
 * 「saveDef is not a function」になる。明示的な関数として出すこと。
 */

/** 宣言を読む（ディレクトリが無ければ空）。 */
export function readDefs(sub: string): Promise<unknown[]> {
  return readJsonDir(sub);
}

/** 宣言を 1 つ書いてコミットする。 */
export function saveDef(
  sub: string,
  file: string,
  data: unknown,
  message: string,
): Promise<void> {
  return writeDef(sub, file, data, message);
}

/** 宣言を 1 つ消してコミットする。 */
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
    // 未設定でも既定値で通す（帳票が出せなくなるより空欄で出るほうがよい）
    printSettings: printSettingsDef.parse(
      settings.find((x) => (x as { id?: string }).id === "print") ?? { id: "print" },
    ),
    requirementMapping: requirementMappingDef.parse(
      settings.find((x) => (x as { id?: string }).id === "requirement-mapping") ?? {
        id: "requirement-mapping",
      },
    ),
    checks: checks.map((c) => checkDef.parse(c)),
  };
}

/** パイプライン定義を検証して defs/pipelines/<id>.json に保存（Gitの真実に追記）。 */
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

/** パイプライン定義を削除（出力データセットが消えたとき等）。 */
export async function deletePipelineDef(id: string): Promise<void> {
  await removeDef("pipelines", `${id}.json`, `パイプライン ${id} を削除`);
}

/** 業務アプリ（ダッシュボード）定義を1つ読む。無ければ空の器を返す。 */
export async function readDashboard(id: string): Promise<DashboardDef> {
  try {
    const file = path.join(await defsDir(), "dashboards", `${id}.json`);
    return dashboardDef.parse(JSON.parse(await fs.readFile(file, "utf8")));
  } catch {
    return dashboardDef.parse({ id, title: id, tiles: [] });
  }
}

/**
 * 業務アプリを保存する（1アプリ＝1ファイル defs/dashboards/<id>.json）。
 * アプリごとにファイルを分けることで、別々のアプリを触った変更が衝突しない。
 */
export async function setDashboard(input: {
  id: string;
  title?: string;
  group?: string;
  description?: string;
  params?: unknown[];
  tiles: unknown[];
}): Promise<void> {
  const cur = await readDashboard(input.id);
  const validated = dashboardDef.parse({
    id: input.id,
    title: input.title ?? cur.title,
    // 画面が送ってこない項目は、保存済みの値を引き継ぐ。
    // 既定で上書きすると、編集して保存しただけで束ね（一覧の分類）が消える
    group: input.group ?? cur.group,
    description: input.description ?? cur.description,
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

/** 業務アプリを削除する。 */
/**
 * 締め（編集ロック）だけを読む。
 * 書き込みは必ず締めを確認するので、そのたびに全定義を読み直さないための入口。
 */
export async function loadEditLocks(): Promise<EditLockDef[]> {
  return (await readJsonDir("locks")).map((l) => editLockDef.parse(l));
}

/**
 * 編集ロック（締め）の設定。データセット 1 つにつき 1 件。
 * until を空にすると締めを解除する（ロック定義ごと消す）。
 */
export async function setEditLock(input: {
  dataset: string;
  label: string;
  column: string;
  until: string;
  reason?: string;
}): Promise<void> {
  const id = `lock_${input.dataset}`;
  if (!input.until.trim()) {
    await removeDef("locks", `${id}.json`, `締めを解除: ${input.label}`);
    return;
  }
  const validated = editLockDef.parse({ ...input, id });
  await writeDef("locks", `${id}.json`, validated, `締めを設定: ${input.label} ${input.until} まで`);
}

/** 帳票の共通見出し（発行元・注記）を保存する。 */
export async function setPrintSettings(input: {
  organization: string;
  note?: string;
}): Promise<void> {
  const validated = printSettingsDef.parse({ id: "print", ...input });
  await writeDef("settings", "print.json", validated, "帳票の見出しを更新");
}

/**
 * オブジェクト型の定義を消す。
 *
 * 消す前に「他の定義がこの型を参照していないか」を確かめる。参照を残したまま
 * 型を消すと、パイプライン・業務アプリ・ルールが存在しない型を指したまま壊れる。
 * 参照が残っていれば消さずに一覧を返し、先に片づけてもらう。
 */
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

/** 検証ルールを保存する。 */
export async function setCheck(input: unknown): Promise<CheckDef> {
  const validated = checkDef.parse(input);
  await writeDef("checks", `${validated.id}.json`, validated, `検証ルールを保存: ${validated.label}`);
  return validated;
}

/** 検証ルールを削除する。 */
export async function deleteCheck(id: string): Promise<void> {
  await removeDef("checks", `${id}.json`, `検証ルールを削除: ${id}`);
}

export async function deleteDashboard(id: string): Promise<void> {
  await removeDef("dashboards", `${id}.json`, `業務アプリ ${id} を削除`);
}

export async function readObjectDef(type: string): Promise<ObjectDef> {
  const { abs } = await defPath("objects", `${type}.json`);
  return objectDef.parse(JSON.parse(await fs.readFile(abs, "utf8")));
}

async function writeObjectDef(def: ObjectDef, message: string): Promise<void> {
  // 検証を通してから保存（壊れた定義を書かない）
  const validated = objectDef.parse(def);
  await writeDef("objects", `${validated.type}.json`, validated, message);
}

/**
 * ノーコードでオブジェクト型を新規作成する。まっさらな基盤から最初の型を作る入口。
 * 同名の型が既にある場合は拒否（上書き＝既存定義の破壊を防ぐ）。
 */
export async function createObjectDef(def: unknown): Promise<ObjectDef> {
  const validated = objectDef.parse(def);
  const dir = path.join(await defsDir(), "objects");
  await fs.mkdir(dir, { recursive: true });
  const files = await fs.readdir(dir).catch(() => [] as string[]);
  if (files.includes(`${validated.type}.json`)) {
    throw new Error(`object type "${validated.type}" already exists`);
  }
  await writeObjectDef(validated, `オブジェクト型 ${validated.type} を作成`);
  return validated;
}

/**
 * AI 提案 (OntologyDiff) を defs/ に適用する＝「確定」。
 * 既に同名属性がある場合はスキップ（冪等）。適用された属性名を返す。
 */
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
      // origin は呼び出し元が指定（AI="ai" / ノーコード="manual"）。ここで上書きしない。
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

/** ノーコードでアクション部品を保存: defs/actions に書く。 */
export async function writeActionDef(def: unknown): Promise<ActionDef> {
  const validated = actionDef.parse(def);
  await writeDef("actions", `${validated.id}.json`, validated, `アクション ${validated.id} を保存`);
  return validated;
}

/** ノーコードのトリガー保存: 自動化部品を defs/triggers に書く。 */
export async function writeTriggerDef(def: unknown): Promise<TriggerDef> {
  const validated = triggerDef.parse(def);
  await writeDef("triggers", `${validated.id}.json`, validated, `トリガー ${validated.id} を保存`);
  return validated;
}

/** ノーコードのコネクション保存: データコネクション定義を defs/connections に書く。 */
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

/** コネクション定義を削除。 */
export async function deleteConnectionDef(id: string): Promise<void> {
  await removeDef("connections", `${id}.json`, `コネクション ${id} を削除`);
}

/** コンター（分析パス）を defs/contours に保存する。 */
export async function writeContourDef(def: unknown): Promise<ContourDef> {
  const validated = contourDef.parse(def);
  await writeDef("contours", `${validated.id}.json`, validated, `コンター ${validated.id} を保存`);
  return validated;
}

/** コンター定義を削除。 */
export async function deleteContourDef(id: string): Promise<void> {
  await removeDef("contours", `${id}.json`, `コンター ${id} を削除`);
}

/** リネージビュー定義を保存。 */
export async function writeLineageViewDef(def: unknown): Promise<LineageViewDef> {
  const validated = lineageViewDef.parse(def);
  await writeDef("lineage", `${validated.id}.json`, validated, `リネージビュー ${validated.id} を保存`);
  return validated;
}

/** リネージビュー定義を削除。 */
export async function deleteLineageViewDef(id: string): Promise<void> {
  await removeDef("lineage", `${id}.json`, `リネージビュー ${id} を削除`);
}

/**
 * オブジェクト型をまとめて保存する（新規・更新のどちらも）。
 * 要件マップの取込のように、複数の型が 1 つのまとまりとして入る経路で使う。
 */
export async function saveObjectDefs(defs: unknown[], message: string): Promise<ObjectDef[]> {
  const validated = defs.map((d) => objectDef.parse(d));
  await writeDefs(
    validated.map((d) => ({ sub: "objects", file: `${d.type}.json`, data: d })),
    message,
  );
  return validated;
}

/** ノーコードで関係（リンク型）を追加: オブジェクト定義の links に追記（冪等）。 */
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
