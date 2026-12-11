import Link from "next/link";
import { Lock } from "lucide-react";

/**
 * 画面の中で「ここは見せてもらえない」を伝える（画面横断の共通部品）。
 *
 * `AccessGate` は作業空間そのものに入れない人向けの全画面。こちらは **入れてはいるが、
 * この画面・このデータが配られていない人** 向けで、ナビの中に出る。
 *
 * 「読み込めませんでした」と同じ見た目にしないこと ―― 壊れているのか配られて
 * いないのかが分からないと、利用者は再読み込みを繰り返し、管理者には何も届かない。
 */
export function NotPermitted({ message }: { message: string }) {
  return (
    <div className="max-w-xl space-y-3 rounded-lg border bg-card p-5">
      <div className="flex items-center gap-2">
        <Lock className="size-4 text-muted-foreground" />
        <h1 className="text-base font-semibold tracking-tight">表示する権限がありません</h1>
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
      <p className="text-sm text-muted-foreground leading-relaxed">
        これは不具合ではありません。必要であれば、管理者に
        <Link href="/access" className="mx-1 underline underline-offset-2">
          アクセス管理
        </Link>
        で所属か本人に配ってもらってください。
      </p>
    </div>
  );
}
