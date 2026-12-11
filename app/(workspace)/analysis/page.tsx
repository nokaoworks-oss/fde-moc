import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { ContourView } from "@/components/contour-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ContourPage() {
  const [reg, datasets] = await Promise.all([loadRegistry(), listDatasets()]);
  return (
    <ContourView
      datasets={datasets.map((d) => ({ id: d.id, name: d.name, columns: d.columns, rowCount: d.rowCount }))}
      saved={reg.contours}
    />
  );
}
