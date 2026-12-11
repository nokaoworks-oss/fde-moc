import { promises as fs } from "fs";
import path from "path";
import { dataRoot } from "@/lib/storage/paths";
import { resolveExchangePath, isPickupTarget, processedName, PROCESSED_DIR } from "./path";

/**
 * ファイル連携の読み書き。server 専用。
 *
 * 外のスクリプトとは **フォルダで約束する**。こちらがスクリプトを実行することはしない ――
 * 任意のコードを基盤の中で走らせる口を開けると、作業空間の分離が意味を失う。
 * 置く／読む側のスクリプトは相手の環境で動かしてもらう。
 */

/**
 * 交換用の場所。**利用者は選べない**（定義に書けるのはこの下の相対位置だけ）。
 * 運用でネットワーク共有や S3 マウントを指したいときは環境変数で差し替える。
 */
export async function exchangeRoot(): Promise<string> {
  const env = process.env.FDEMOC_FILE_EXCHANGE_DIR;
  const root = env ? path.resolve(env) : path.join(await dataRoot(), "exchange");
  await fs.mkdir(root, { recursive: true });
  return root;
}

/** 定義の相対位置を、交換用の場所の下の実パスに直す。 */
export async function exchangeDir(sub: string): Promise<string> {
  const abs = resolveExchangePath(await exchangeRoot(), sub);
  await fs.mkdir(abs, { recursive: true });
  return abs;
}

export type PickedFile = { name: string; abs: string; bytes: Buffer };

/** 取り込む対象のファイルを名前順に拾う（まだ動かさない）。 */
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

/**
 * 取り込めたファイルを退避する。**消さずに移す。**
 *
 * 置いたままにすると次回また同じ行を取り込む（追記だと静かに二重になる）。
 * かといって消すと、取り込み結果がおかしかったときに元を確かめられない。
 */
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

/** データセットを書き出す。相手のスクリプトはこのフォルダを読む。 */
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
