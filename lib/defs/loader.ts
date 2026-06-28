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
  type ObjectDef,
  type PipelineDef,
  type ActionDef,
  type OntologyRegistry,
} from "@/lib/ontology/schema";
import type { OntologyDiff } from "@/lib/ai/types";

/**
 * defs/ ディレクトリ（Git で版管理する「唯一の真実」）を読み込み、
 * Zod で検証してレジストリを返す。検証エラーは即座に投げる（CI の土台）。
 * fs を使うため server 専用。Route Handler / Server Component からのみ import すること。
 */

const DEFS_DIR = path.join(process.cwd(), "defs");

async function readJsonDir(sub: string): Promise<unknown[]> {
  const dir = path.join(DEFS_DIR, sub);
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

export async function loadRegistry(): Promise<OntologyRegistry> {
  const [objs, pipes, dashes, rules, actions, flows] = await Promise.all([
    readJsonDir("objects"),
    readJsonDir("pipelines"),
    readJsonDir("dashboards"),
    readJsonDir("rules"),
    readJsonDir("actions"),
    readJsonDir("flows"),
  ]);
  return {
    objects: objs.map((o) => objectDef.parse(o)),
    pipelines: pipes.map((p) => pipelineDef.parse(p)),
    dashboards: dashes.map((d) => dashboardDef.parse(d)),
    rules: rules.map((r) => ruleDef.parse(r)),
    actions: actions.map((a) => actionDef.parse(a)),
    flows: flows.map((f) => flowDef.parse(f)),
  };
}

function objectPath(type: string): string {
  return path.join(DEFS_DIR, "objects", `${type}.json`);
}

/** パイプライン定義を検証して保存（ノーコードのマッピング編集が書き込む）。
 * ファイル名と id が一致しないことがあるため、同 id の既存ファイルを探して上書きする
 * （無ければ id.json を新規作成）。これで重複定義を作らない。 */
export async function writePipelineDef(def: unknown): Promise<PipelineDef> {
  const validated = pipelineDef.parse(def);
  const dir = path.join(DEFS_DIR, "pipelines");
  await fs.mkdir(dir, { recursive: true });
  let target = path.join(dir, `${validated.id}.json`);
  try {
    for (const f of await fs.readdir(dir)) {
      if (!f.endsWith(".json")) continue;
      const raw = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      if (raw?.id === validated.id) {
        target = path.join(dir, f);
        break;
      }
    }
  } catch {
    /* none */
  }
  await fs.writeFile(target, JSON.stringify(validated, null, 2) + "\n", "utf8");
  return validated;
}

export async function readObjectDef(type: string): Promise<ObjectDef> {
  const raw = JSON.parse(await fs.readFile(objectPath(type), "utf8"));
  return objectDef.parse(raw);
}

async function writeObjectDef(def: ObjectDef): Promise<void> {
  // 検証を通してから保存（壊れた定義を書かない）
  const validated = objectDef.parse(def);
  await fs.writeFile(
    objectPath(validated.type),
    JSON.stringify(validated, null, 2) + "\n",
    "utf8",
  );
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
    if (added.length) await writeObjectDef(def);
    results.push({ objectType: type, added });
  }
  return results;
}

/** ノーコードでアクション部品を保存: defs/actions に書く。 */
export async function writeActionDef(def: unknown): Promise<ActionDef> {
  const validated = actionDef.parse(def);
  await fs.mkdir(path.join(DEFS_DIR, "actions"), { recursive: true });
  await fs.writeFile(
    path.join(DEFS_DIR, "actions", `${validated.id}.json`),
    JSON.stringify(validated, null, 2) + "\n",
    "utf8",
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
  await writeObjectDef(def);
  return { added: true };
}
