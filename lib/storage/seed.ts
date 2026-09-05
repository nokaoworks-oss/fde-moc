import { promises as fs } from "fs";
import path from "path";
import { defsRootFor } from "./paths";
import { LOCAL_TENANT } from "@/lib/tenants/id";

/**
 * 単体インストールの定義を、初回だけ永続ボリュームへ用意する（server 専用）。
 *
 * コンテナで動かすとき、定義がイメージの中にあると再デプロイのたびに
 * 本番で作った型・業務アプリが消える。だから `FDEMOC_DEFS_DIR` で外を指す。
 * ところが空のボリュームを指すと、今度は**イメージに入れて配った定義が
 * 一度も使われない**（起動したら何も無い基盤が出てくる）。
 * その橋渡しがここ。
 *
 * 守っている条件は 2 つ:
 *  - `FDEMOC_DEFS_DIR` が明示されているときだけ動く。指定が無ければイメージ内の
 *    defs をそのまま読むので、写す先が無い。
 *  - 空のときだけ写す。中身があれば絶対に触らない ―― 起動のたびに上書きすると、
 *    運用中に作った定義が黙って消える（一番あってはならない失敗）。
 *
 * 作業空間（テナント）の定義には **意図的に何も配らない**。見本の型が並んだ状態で
 * 始まると、どれが自分のものか分からず、入口の案内も「完了」と出てしまう。
 */
export async function seedDefsIfEmpty(): Promise<
  { seeded: false; reason: string } | { seeded: true; from: string; to: string; files: number }
> {
  const target = process.env.FDEMOC_DEFS_DIR;
  if (!target) return { seeded: false, reason: "FDEMOC_DEFS_DIR が未設定（イメージ内の定義をそのまま使う）" };

  const to = defsRootFor(LOCAL_TENANT);
  const from = path.join(process.cwd(), "defs");

  const entries = await fs.readdir(to).catch(() => null);
  if (entries && entries.length > 0)
    return { seeded: false, reason: "既に定義がある（触らない）" };

  const seedEntries = await fs.readdir(from).catch(() => null);
  if (!seedEntries || seedEntries.length === 0)
    return { seeded: false, reason: "配る定義がイメージに無い" };

  // 同じ場所を指している場合に自分自身へ写さない
  if (path.resolve(from) === path.resolve(to))
    return { seeded: false, reason: "配布元と配布先が同じ" };

  await fs.mkdir(to, { recursive: true });
  await fs.cp(from, to, { recursive: true });
  return { seeded: true, from, to, files: seedEntries.length };
}
