import { promises as fs } from "fs";
import path from "path";
import { defsDir, commitDefs } from "@/lib/branches/git";

async function defPath(sub: string, file: string): Promise<{ dir: string; abs: string }> {
  const root = await defsDir();
  const dir = path.resolve(root, sub);
  const abs = path.resolve(dir, file);
  const sane = (s: string) => s.length > 0 && !/[\/]/.test(s);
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

export async function readAllJson(sub: string): Promise<unknown[]> {
  const dir = path.join(await defsDir(), sub);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const jsons = files.filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    jsons.map(async (f) => JSON.parse(await fs.readFile(path.join(dir, f), "utf8"))),
  );
}

export async function readJson(sub: string, file: string): Promise<unknown> {
  const { abs } = await defPath(sub, file);
  return JSON.parse(await fs.readFile(abs, "utf8"));
}

export async function listFiles(sub: string): Promise<string[]> {
  const dir = path.join(await defsDir(), sub);
  return fs.readdir(dir).catch(() => [] as string[]);
}

export async function writeJsonFiles(
  files: { sub: string; file: string; data: unknown }[],
  message: string,
): Promise<void> {
  for (const f of files) {
    const { dir, abs } = await defPath(f.sub, f.file);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(abs, JSON.stringify(f.data, null, 2) + "\n", "utf8");
  }
  await commitDefs(message);
}

export async function removeJsonFile(sub: string, file: string, message: string): Promise<void> {
  const { abs } = await defPath(sub, file);
  try {
    await fs.unlink(abs);
  } catch {
    return;
  }
  await commitDefs(message);
}
