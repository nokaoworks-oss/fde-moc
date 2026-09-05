import { promises as fs } from "fs";
import { tenantsRoot } from "@/lib/storage/paths";
import { isValidTenantId } from "./id";

/**
 * ディスクに実体のある作業空間の一覧（server 専用）。
 *
 * 普段の読み書きは「今リクエストしている人の作業空間」だけを見ればよく、
 * 一覧は要らない。要るのは **運用が全体を横断するとき**だけ ―― バックアップがそれ。
 *
 * ここが無いと、起動時の自動バックアップはリクエストの外で走るために
 * 単体インストールの置き場しか見ず、**契約している会社のデータを 1 件も取らない**。
 * しかも取れていないことが分かるのは、失って復旧しようとした瞬間になる。
 */
export async function knownTenants(): Promise<string[]> {
  const entries = await fs.readdir(tenantsRoot(), { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && isValidTenantId(e.name))
    .map((e) => e.name)
    .sort();
}
