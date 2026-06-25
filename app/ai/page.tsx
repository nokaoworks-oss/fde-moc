import { AiStructuring } from "@/components/ai-structuring";

export default function AiPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">AI構造化</h1>
        <p className="text-muted-foreground text-sm mt-1 max-w-2xl">
          現場の断片メモを、AIが多段の問答で言語化支援＋一般論の抜け漏れ補完。
          差分を確認して確定すると、Ontology（定義）に属性が追加され、画面・集計が自動追従します。
        </p>
      </div>
      <AiStructuring />
    </div>
  );
}
