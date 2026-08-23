import { BranchingView } from "@/components/branching-view";

export default function BranchingPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">ブランチ管理（Global Branching）</h1>
        <p className="text-sm text-muted-foreground mt-1">
          全アプリ横断の作業空間。いつ・誰が・どんなブランチを切ったかを管理し、main への提案を作成します。
        </p>
      </div>
      <BranchingView />
    </div>
  );
}
