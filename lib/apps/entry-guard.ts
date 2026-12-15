import { loadRegistry } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";
import { entryTargetsOf, replaceWarning } from "@/lib/apps/entry";

export async function replaceWarningFor(datasetId: string): Promise<string | null> {
  const [reg, meta] = await Promise.all([loadRegistry(), getDatasetMeta(datasetId)]);
  if (!meta) return null;
  return replaceWarning(meta.name, entryTargetsOf(reg.dashboards, datasetId));
}
