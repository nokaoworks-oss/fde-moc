import { PipelineEditor } from "@/components/pipeline-editor";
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
          起点のデータセットから加工ノードをつないで、出力にするノードを 1 つ選びます。ノードを選ぶと右側で中身を直せます（分岐・合流も書けます）。
        </p>
      </div>
      <PipelineEditor />
    </div>
  );
}
