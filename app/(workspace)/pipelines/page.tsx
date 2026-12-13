import { PipelinePanel } from "@/components/pipeline-panel";
import { IssueButton } from "@/components/issue-button";

export default function PipelinesPage() {
  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">パイプライン</h1>
          <IssueButton target="パイプライン" />
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          起点のデータセットから加工ノードをつないで、出力にするノードを 1 つ選びます。ノードを選ぶと、下に結果の表が出ます（設定はそこを開いて直します）。
        </p>
      </div>
      <PipelinePanel />
    </div>
  );
}
