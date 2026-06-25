import { LineageGraph } from "@/components/lineage-graph";

export default function LineagePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">データ系譜（Lineage）</h1>
        <p className="text-muted-foreground text-sm mt-1">
          ソースファイル →（パイプライン）→ オブジェクトの流れと、オブジェクト間の関係。
          新しい属性の出所もここに現れます。
        </p>
      </div>
      <LineageGraph />
    </div>
  );
}
