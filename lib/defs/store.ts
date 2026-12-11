import { promises as fs } from "fs";
import path from "path";
import { defsDir, commitDefs } from "@/lib/branches/git";

/**
 * defs（宣言的定義）の **置き場と読み書き** の口。server 専用。
 *
 * ここが「defs がどこにあり、どう保存されるか」を知る唯一の場所で、
 * `lib/defs/loader.ts` は **検証と業務の都合だけ**を持つ（置き場を知らない）。
 *
 * なぜ分けたか ―― いまの実装は「ローカル FS ＋ Git worktree」だが、
 * 製品版（AWS 上のマルチテナント）では成り立たない。共有ストレージ上の Git は
 * ロックが信頼できず、テナントごとにリポジトリを持つ形にも無理がある。
 * 差し替えるとき、置き場を知る場所が 2 つに割れていると **片方だけ直して静かに壊れる**。
 * だから先に 1 つへ寄せてある。差し替えるのはこのファイルの中身だけ。
 *
 * defs の **中身** は Zod 検証済みの JSON で、置き場が変わっても何も変わらない。
 * 置き場に依存しているのは、この口が持つ 5 つの操作だけ。
 */

/**
 * 置き場（defs/<sub>/<file>）を決める。**定義に触る読み書きは全てここを通る。**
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

/** defs/<sub>/ の .json を名前順に全部読む。無ければ空。 */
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

/** defs/<sub>/<file> を 1 つ読む。無ければ投げる（呼び出し側が既定値を決める）。 */
export async function readJson(sub: string, file: string): Promise<unknown> {
  const { abs } = await defPath(sub, file);
  return JSON.parse(await fs.readFile(abs, "utf8"));
}

/** defs/<sub>/ にあるファイル名を挙げる。無ければ空。 */
export async function listFiles(sub: string): Promise<string[]> {
  const dir = path.join(await defsDir(), sub);
  return fs.readdir(dir).catch(() => [] as string[]);
}

/**
 * 定義ファイルを書いて **1 回だけ** コミットする。
 *
 * 1 度の取込で 10 個の型を作ると 10 個のコミットになり、履歴から
 * 「この取込で何が入ったか」が読めなくなるので、まとめて 1 コミットにする。
 */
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

/** 定義ファイルを 1 つ消してコミットする。無ければ何もしない（コミットもしない）。 */
export async function removeJsonFile(sub: string, file: string, message: string): Promise<void> {
  const { abs } = await defPath(sub, file);
  try {
    await fs.unlink(abs);
  } catch {
    return;
  }
  await commitDefs(message);
}
