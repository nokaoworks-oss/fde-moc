"use client";

import { useState } from "react";
import { UserRound, Check, ChevronDown, Plus } from "lucide-react";
import { useCurrentUser, setUser, knownUsers, UNSET_USER } from "@/lib/use-user";

/**
 * 現在の利用者を選ぶ。変更履歴の「誰が」に使う。
 *
 * これは本人確認ではない（認証はまだ無い）。認証を入れたら
 * `lib/users/context.ts` の currentUser() をセッション由来に差し替え、
 * この部品は表示だけに退く。
 */
export function UserSwitcher() {
  const current = useCurrentUser();
  const [known, setKnown] = useState<string[]>([]);
  const [open, setOpen] = useState(false);

  // localStorage はサーバに無いので、開くときに読む（レンダー中には触らない）
  function toggle() {
    if (!open) setKnown(knownUsers());
    setOpen((v) => !v);
  }

  function pick(name: string) {
    setUser(name);
    setKnown(knownUsers());
    setOpen(false);
  }

  function add() {
    const name = prompt("利用者名を入力してください（変更履歴に記録されます）")?.trim();
    if (name) pick(name);
  }

  const unset = current === UNSET_USER;

  return (
    <div className="relative">
      <button
        onClick={toggle}
        className={
          "inline-flex items-center gap-1.5 rounded-md border px-2.5 h-9 text-sm hover:bg-accent " +
          (unset ? "border-destructive/50 text-destructive" : "")
        }
        title="変更履歴に記録される利用者"
      >
        <UserRound className="size-4 text-muted-foreground" />
        <span className="font-medium max-w-32 truncate">{current}</span>
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-1 z-20 w-56 rounded-md border bg-popover shadow-md p-1">
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              追加・訂正・削除の記録に残ります
            </div>
            {known.map((k) => (
              <button
                key={k}
                onClick={() => pick(k)}
                className="w-full flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent text-left"
              >
                <Check className={"size-3.5 " + (k === current ? "opacity-100" : "opacity-0")} />
                <span className="truncate">{k}</span>
              </button>
            ))}
            <button
              onClick={add}
              className="w-full flex items-center gap-2 rounded px-2 py-1.5 text-sm text-primary hover:bg-accent text-left"
            >
              <Plus className="size-3.5" /> 利用者を追加
            </button>
          </div>
        </>
      )}
    </div>
  );
}
