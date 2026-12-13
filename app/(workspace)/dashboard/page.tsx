import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { WorkshopView } from "@/components/workshop-view";
import { WorkshopPicker } from "@/components/workshop-picker";
import { IssueButton } from "@/components/issue-button";

/**
 * ダッシュボード。
 *
 * `?id=` が無いときは **どのアプリを開くかを選ぶ一覧**、あるときはそのアプリ。
 * 最初から 1 本を開いてしまうと、アプリが増えたときに
 * 「いま何が開いているのか」「他に何があるのか」が分からなくなる。
 * URL にアプリが出るので、毎日使うものはそのままブックマークできる。
 */
export default async function WorkshopPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : undefined;
  // 「新しいアプリを作成」から来たとき（まだ id が無い、保存前の空のアプリ）
  const creating = sp.new === "1";

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">業務アプリ</h1>
          <IssueButton target="業務アプリ" />
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          {id || creating
            ? "オントロジーのデータをウィジェットで組み合わせ、業務アプリをノーコードで構築します。"
            : "開く業務アプリを選んでください。業務ごとにアプリを足していけます。"}
        </p>
      </div>
      {id || creating ? (
        <>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-3.5" />
            アプリの一覧へ
          </Link>
          <WorkshopView />
        </>
      ) : (
        <WorkshopPicker />
      )}
    </div>
  );
}
