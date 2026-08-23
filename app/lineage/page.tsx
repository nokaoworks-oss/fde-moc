import { LineageGraph } from "@/components/lineage-graph";
import { LineageTopbar } from "@/components/lineage-topbar";

export default async function LineagePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">データリネージ</h1>
      <LineageTopbar />
      <LineageGraph viewId={view} />
    </div>
  );
}
