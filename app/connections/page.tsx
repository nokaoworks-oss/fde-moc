import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { ConnectionsView } from "@/components/connections-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ConnectionsPage() {
  const [reg, datasets] = await Promise.all([loadRegistry(), listDatasets()]);
  const connections = reg.connections.map((c) => ({
    id: c.id,
    label: c.label,
    url: c.source.url,
    method: c.source.method,
    dataset: c.dataset,
    schedule: c.schedule,
    transaction: c.transaction,
    outbound: c.outbound
      ? { url: c.outbound.url, onDatasetUpdate: c.outbound.onDatasetUpdate }
      : null,
  }));
  return (
    <ConnectionsView
      connections={connections}
      datasetNames={datasets.map((d) => d.name)}
    />
  );
}
