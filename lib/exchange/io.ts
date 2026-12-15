import { promises as fs } from "fs";
import path from "path";
import { dataRoot } from "@/lib/storage/paths";
import { resolveExchangePath, isPickupTarget, processedName, PROCESSED_DIR } from "./path";

export async function exchangeRoot(): Promise<string> {
  const env = process.env.FDEMOC_FILE_EXCHANGE_DIR;
  const root = env ? path.resolve(env) : path.join(await dataRoot(), "exchange");
  await fs.mkdir(root, { recursive: true });
  return root;
}

export async function exchangeDir(sub: string): Promise<string> {
  const abs = resolveExchangePath(await exchangeRoot(), sub);
  await fs.mkdir(abs, { recursive: true });
  return abs;
}

export type PickedFile = { name: string; abs: string; bytes: Buffer };

export async function pickupFiles(sub: string): Promise<PickedFile[]> {
  const dir = await exchangeDir(sub);
  const names = (await fs.readdir(dir).catch(() => [] as string[])).filter(isPickupTarget).sort();
  const out: PickedFile[] = [];
  for (const name of names) {
    const abs = path.join(dir, name);
    if (!(await fs.stat(abs)).isFile()) continue;
    out.push({ name, abs, bytes: await fs.readFile(abs) });
  }
  return out;
}

export async function markProcessed(sub: string, files: PickedFile[]): Promise<void> {
  if (files.length === 0) return;
  const dir = await exchangeDir(sub);
  const done = path.join(dir, PROCESSED_DIR);
  await fs.mkdir(done, { recursive: true });
  const at = new Date();
  for (const f of files) {
    await fs.rename(f.abs, path.join(done, processedName(f.name, at)));
  }
}

export async function writeExport(
  sub: string,
  filename: string,
  bytes: Buffer | string,
): Promise<string> {
  const dir = await exchangeDir(sub);
  const abs = path.join(dir, filename);
  await fs.writeFile(abs, bytes);
  return abs;
}
