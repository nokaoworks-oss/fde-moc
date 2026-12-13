import { loadRegistry } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";
import { entryTargetsOf, replaceWarning } from "@/lib/apps/entry";

/**
 * 全置換の取込の前に、人へ見せる注意（server 専用）。
 *
 * 登録アプリの入力先に全置換で取り込むと、画面から登録した行が消える。**止めずに、
 * 確認させる**（確認されたら実行してよい）。取り消せない操作は、実行前に人へ見せる。
 * 注意が要らなければ null。
 */
export async function replaceWarningFor(datasetId: string): Promise<string | null> {
  const [reg, meta] = await Promise.all([loadRegistry(), getDatasetMeta(datasetId)]);
  if (!meta) return null;
  return replaceWarning(meta.name, entryTargetsOf(reg.dashboards, datasetId));
}
