import { promises as fs } from "fs";
import path from "path";
import {
  objectDef,
  pipelineDef,
  dashboardDef,
  ruleDef,
  type ObjectDef,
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
  const [objs, pipes, dashes, rules] = await Promise.all([
    readJsonDir("objects"),
    readJsonDir("pipelines"),
    readJsonDir("dashboards"),
    readJsonDir("rules"),
  ]);
  return {
    objects: objs.map((o) => objectDef.parse(o)),
    pipelines: pipes.map((p) => pipelineDef.parse(p)),
    dashboards: dashes.map((d) => dashboardDef.parse(d)),
    rules: rules.map((r) => ruleDef.parse(r)),
  };
}

function objectPath(type: string): string {
  return path.join(DEFS_DIR, "objects", `${type}.json`);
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
