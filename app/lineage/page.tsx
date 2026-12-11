import { LineageGraph } from "@/components/lineage-graph";
import { LineageTopbar } from "@/components/lineage-topbar";
import { IssueButton } from "@/components/issue-button";

export default async function LineagePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">データ来歴</h1>
          <IssueButton target="データ来歴" />
        </div>
      <LineageTopbar />
      <LineageGraph viewId={view} />
    </div>
  );
}
