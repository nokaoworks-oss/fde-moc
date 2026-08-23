import { PipelineEditor } from "@/components/pipeline-editor";

export default function PipelinesPage() {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">パイプライン</h1>
        <p className="text-sm text-muted-foreground mt-1">
          キャンバスにデータセットを置き、ノードを選んで下部の加工エディタで 絞込・型変換・集計・結合 を積み、出力データセットを作ります。
        </p>
      </div>
      <PipelineEditor />
    </div>
  );
}
