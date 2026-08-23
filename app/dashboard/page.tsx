import { WorkshopView } from "@/components/workshop-view";

export default function WorkshopPage() {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">ワークショップ</h1>
        <p className="text-sm text-muted-foreground mt-1">
          オントロジーのデータをウィジェットで組み合わせ、業務アプリ/ダッシュボードをノーコードで構築します。
        </p>
      </div>
      <WorkshopView />
    </div>
  );
}
