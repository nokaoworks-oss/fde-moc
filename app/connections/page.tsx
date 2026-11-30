import { loadRegistry } from "@/lib/defs/loader";
import { listDatasets } from "@/lib/datasets/store";
import { ConnectionsView } from "@/components/connections-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ConnectionsPage() {
  const [reg, datasets] = await Promise.all([loadRegistry(), listDatasets()]);
  // 画面で編集できるよう、定義の中身をそのまま渡す。
  // **ヘッダーの値（認証情報）だけは渡さない** ―― 画面に送れば、その職員の
  // ブラウザに API キーが配られることになる。名前だけ見せて、値はサーバに置いたまま
  // 引き継ぐ（app/api/defs/connection）。
  const connections = reg.connections.map((c) => ({
    id: c.id,
    label: c.label,
    source: {
      url: c.source.url,
      method: c.source.method,
      rowsPath: c.source.rowsPath,
      fields: c.source.fields,
      headerKeys: c.source.headers.map((h) => h.key),
    },
    dataset: c.dataset,
    schedule: c.schedule,
    transaction: c.transaction,
    outbound: c.outbound
      ? {
          url: c.outbound.url,
          method: c.outbound.method,
          onDatasetUpdate: c.outbound.onDatasetUpdate,
          headerKeys: c.outbound.headers.map((h) => h.key),
        }
      : null,
  }));
  return (
    <ConnectionsView
      connections={connections}
      datasetNames={datasets.map((d) => d.name)}
    />
  );
}
