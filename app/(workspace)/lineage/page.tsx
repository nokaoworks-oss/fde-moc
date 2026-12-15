import { LineageGraphPanel } from "@/components/lineage-graph-panel";
import { LineageTopbar } from "@/components/lineage-topbar";
import { IssueButton } from "@/components/issue-button";
import { currentAccess } from "@/lib/accounts/context";
import { canOpen } from "@/lib/accounts/scope";

export default async function LineagePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const raw = canOpen(await currentAccess(), "data:raw");
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">データ来歴</h1>
          {!raw && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              あなたの業務に配られている来歴ファイルを表示しています。
            </p>
          )}
        </div>
        <IssueButton target="データ来歴" />
      </div>
      {raw && <LineageTopbar />}
      <LineageGraphPanel viewId={view} shared={!raw} />
    </div>
  );
}
