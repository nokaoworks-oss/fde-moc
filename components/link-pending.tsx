"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

/**
 * リンクを押してから次の画面が出るまでの「効いている」印。
 * **`<Link>` の子孫に置くこと**（`useLinkStatus` はそこでしか動かない）。
 *
 * なぜ `loading.tsx` ではなくこれか:
 * `loading.tsx` を置くと押した瞬間に中身が消えて読込表示に変わるが、
 * **中身が出るまでが遅くなる**（実測で 100ms → 330〜350ms）。
 * このアプリは 1 ページ 30〜130ms で返るので、消して待つより
 * 前の画面を残したまま「押した」ことだけ伝えるほうが速く、ちらつきもない。
 *
 * 常に描画して透明度だけ変える ―― 出たり消えたりさせると、
 * 押すたびに行の幅が動く。
 */
export function LinkPending({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <Loader2
      aria-hidden
      className={`size-3.5 shrink-0 animate-spin transition-opacity duration-150 ${
        pending ? "opacity-100" : "opacity-0"
      } ${className}`}
    />
  );
}
