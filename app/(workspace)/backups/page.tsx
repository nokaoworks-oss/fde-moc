import { BackupView } from "@/components/backup-view";

export default function BackupsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">バックアップ</h1>
        <p className="text-sm text-muted-foreground mt-1">
          全ブランチのデータを世代で保存し、任意の時点に戻せます。定義（オントロジー・パイプライン・業務アプリ）は
          Git が版管理しているため、ここではデータのみを扱います。
        </p>
      </div>
      <BackupView />
    </div>
  );
}
