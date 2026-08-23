import { BuildsView } from "@/components/builds-view";

export default function BuildsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">ビルド</h1>
        <p className="text-sm text-muted-foreground mt-1">
          データセット/ブランチのビルド（パイプライン再計算）の履歴。行をクリックすると進行状況・ログを確認できます。
        </p>
      </div>
      <BuildsView />
    </div>
  );
}
