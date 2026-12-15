import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { ConnectionsView } from "@/components/connections-view";
import { literalSecretHeaders } from "@/lib/connections/secrets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ConnectionsPage() {
  const [reg, datasets] = await Promise.all([loadRegistry(), listDatasets()]);
  const connections = reg.connections.map((c) => ({
    id: c.id,
    label: c.label,
    source: !c.source
      ? null
      : c.source.kind === "file"
        ? {
            kind: "file" as const,
            dir: c.source.dir,
            url: "",
            method: "GET" as const,
            rowsPath: "",
            fields: [] as string[],
            headerKeys: [] as string[],
            literalKeys: [] as string[],
          }
        : {
            kind: "rest" as const,
            dir: "",
            url: c.source.url,
            method: c.source.method,
            rowsPath: c.source.rowsPath,
            fields: c.source.fields,
            headerKeys: c.source.headers.map((h) => h.key),
            literalKeys: literalSecretHeaders(c.source.headers),
          },
    dataset: c.dataset,
    schedule: c.schedule,
    transaction: c.transaction,
    outbound: !c.outbound
      ? null
      : c.outbound.kind === "file"
        ? {
            kind: "file" as const,
            dir: c.outbound.dir,
            format: c.outbound.format,
            url: "",
            method: "POST" as const,
            onDatasetUpdate: c.outbound.onDatasetUpdate,
            headerKeys: [] as string[],
            literalKeys: [] as string[],
          }
        : {
            kind: "rest" as const,
            dir: "",
            format: "csv" as const,
            url: c.outbound.url,
            method: c.outbound.method,
            onDatasetUpdate: c.outbound.onDatasetUpdate,
            headerKeys: c.outbound.headers.map((h) => h.key),
            literalKeys: literalSecretHeaders(c.outbound.headers),
          },
  }));
  return (
    <ConnectionsView
      connections={connections}
      datasetNames={datasets.map((d) => d.name)}
    />
  );
}
