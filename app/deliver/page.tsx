import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { DeliverView } from "@/components/deliver-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function DeliverPage() {
  const [reg, datasets] = await Promise.all([loadRegistry(), listDatasets()]);
  return (
    <DeliverView
      datasets={datasets.map((d) => ({ id: d.id, label: d.name }))}
      types={reg.objects.map((o) => ({ type: o.type, label: o.label }))}
      dashboards={reg.dashboards.map((d) => ({ id: d.id, label: d.title }))}
      outbound={reg.connections
        .filter((c) => c.outbound)
        .map((c) => ({
          id: c.id,
          label: c.label,
          kind: c.outbound!.kind,
          // 宛先そのものは出さない。URL には鍵が載ることがある
          auto: c.outbound!.onDatasetUpdate,
        }))}
    />
  );
}
