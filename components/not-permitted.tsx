import Link from "next/link";
import { Lock } from "lucide-react";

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
