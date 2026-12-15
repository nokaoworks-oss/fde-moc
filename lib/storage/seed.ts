import { promises as fs } from "fs";
import path from "path";
import { defsRootFor } from "./paths";
import { LOCAL_TENANT } from "@/lib/tenants/id";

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

  if (path.resolve(from) === path.resolve(to))
    return { seeded: false, reason: "配布元と配布先が同じ" };

  await fs.mkdir(to, { recursive: true });
  await fs.cp(from, to, { recursive: true });
  return { seeded: true, from, to, files: seedEntries.length };
}
