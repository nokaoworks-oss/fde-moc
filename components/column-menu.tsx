"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, BarChart3, ChevronDown, Filter, X } from "lucide-react";
import type { AttributeDef } from "@/lib/ontology/schema";
import {
  OP_LABELS,
  STATS_ANCHOR,
  listHref,
  needsValue,
  opsFor,
  valueChoices,
  withFilter,
  withSort,
  withStat,
  withoutSort,
  type ListOp,
  type ListQuery,
} from "@/lib/ontology/list-query";
import { DROPDOWN_ITEM } from "@/components/ui/pickers";
import { ValueFilter } from "@/components/value-filter";

/**
 * 一覧の項目名を押すと開くメニュー ―― 昇順・降順・フィルター・統計値。
 * フィルターは表計算（Excel）と同じ ―― 値を打って探すことも、値の一覧から選ぶこともできる
 * （`value-filter.tsx`）。「以上」「を含む」のような条件は、その下の「条件を指定」に畳んである。
 *
 * **指定は URL に持つ**（`lib/ontology/list-query.ts`）。押すと URL が変わり、サーバーが
 * 絞って並べ直す。表の枠は縦横にスクロールして中身を切るので、メニューは枠の中に置かず、
 * 画面に固定して出す（枠の中だと、下のほうの行にかかって切れる）。
 */
export function ColumnMenu({
  type,
  attr,
  query,
}: {
  type: string;
  attr: AttributeDef;
  query: ListQuery;
}) {
  const router = useRouter();
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const ops = opsFor(attr.type);
  const [op, setOp] = useState<ListOp>(ops[0]);
  const [value, setValue] = useState("");
  const choices = valueChoices(attr);

  const sorted = query.sort?.attribute === attr.name ? query.sort.dir : undefined;
  const filtered = query.filters.some((f) => f.attribute === attr.name);
  const stat = query.stat === attr.name;

  const open = at !== null;
  const close = () => setAt(null);
  const go = (q: ListQuery, hash?: string) => {
    close();
    router.push(listHref(type, q, hash));
  };

  function toggle() {
    if (at) return close();
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    // 右端からはみ出さないように寄せる
    setAt({ x: Math.max(8, Math.min(r.left, window.innerWidth - 308)), y: r.bottom + 4 });
  }

  // 画面の下にはみ出すなら上へずらす（低い画面でも全部の項目が見える）。
  // **高さは開いたあとも変わる**（値の一覧を読み込むと伸びる）ので、開いた瞬間だけでなく、
  // 大きさが変わるたびに測り直す
  useEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const fit = () => {
      const h = el.getBoundingClientRect().height;
      setAt((cur) => {
        if (!cur) return cur;
        const y = Math.max(8, Math.min(cur.y, window.innerHeight - h - 8));
        return y === cur.y ? cur : { x: cur.x, y };
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // 外を押す・Esc・スクロール（位置がずれるので）で閉じる
  useEffect(() => {
    if (!at) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    // メニュー自身の中（値の一覧）のスクロールでは閉じない。表やページがスクロールしたときだけ閉じる
    // （そのときはメニューの位置がずれる）。キャプチャで受けるので、中のスクロールも届く
    const scroll = (e: Event) => {
      if (e.target instanceof Node && panel.current?.contains(e.target)) return;
      close();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  const canAdd = !needsValue(op) || value.trim() !== "";

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        title="並び替え・絞り込み・統計値"
        className="inline-flex items-center gap-1 rounded hover:text-foreground"
      >
        {attr.label}
        {sorted === "asc" && <ArrowUp className="size-3 text-primary" />}
        {sorted === "desc" && <ArrowDown className="size-3 text-primary" />}
        {filtered && <Filter className="size-3 text-primary" />}
        {stat && <BarChart3 className="size-3 text-primary" />}
        <ChevronDown className="size-3 text-muted-foreground" />
      </button>
      {at &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            style={{ top: at.y, left: at.x }}
            className="fixed z-50 max-h-[calc(100vh-1rem)] w-72 overflow-auto rounded-md border bg-popover p-1 text-sm font-normal shadow-lg"
          >
            <div className="truncate px-2 py-1 text-xs font-medium text-muted-foreground">
              {attr.label}
            </div>
            <button
              type="button"
              className={DROPDOWN_ITEM}
              onClick={() => go(withSort(query, attr.name, "asc"))}
            >
              <ArrowUp className="size-4" /> 昇順表示{sorted === "asc" && "（いま）"}
            </button>
            <button
              type="button"
              className={DROPDOWN_ITEM}
              onClick={() => go(withSort(query, attr.name, "desc"))}
            >
              <ArrowDown className="size-4" /> 降順表示{sorted === "desc" && "（いま）"}
            </button>
            {sorted && (
              <button type="button" className={DROPDOWN_ITEM} onClick={() => go(withoutSort(query))}>
                <X className="size-4" /> 並び替えを解除
              </button>
            )}

            <div className="my-1 border-t" />
            <div className="flex items-center gap-1.5 px-2 pt-1 text-xs font-medium text-muted-foreground">
              <Filter className="size-3.5" /> フィルター
            </div>
            <ValueFilter type={type} attr={attr} query={query} onApply={(q) => go(q)} />

            <details className="px-2 pb-1.5">
              <summary className="cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground">
                条件を指定して絞り込む（以上・を含む など）
              </summary>
            <form
              className="space-y-1.5 pt-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (canAdd) go(withFilter(query, { attribute: attr.name, op, value: value.trim() }));
              }}
            >
              <select
                value={op}
                onChange={(e) => setOp(e.target.value as ListOp)}
                className="h-8 w-full rounded-md border bg-background px-2 text-sm"
              >
                {ops.map((o) => (
                  <option key={o} value={o}>
                    {attr.label}
                    {OP_LABELS[o]}
                  </option>
                ))}
              </select>
              {needsValue(op) &&
                (choices ? (
                  <select
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                  >
                    <option value="">選んでください</option>
                    {choices.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="値"
                    inputMode={attr.type === "number" ? "decimal" : undefined}
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                  />
                ))}
              <button
                type="submit"
                disabled={!canAdd}
                className="h-8 w-full rounded-md border text-sm hover:bg-accent disabled:opacity-50"
              >
                この条件で絞り込む
              </button>
            </form>

            </details>

            <div className="my-1 border-t" />
            <button
              type="button"
              className={DROPDOWN_ITEM}
              // 統計値は一覧の下に出るので、開いたらそこまでスクロールする
              onClick={() => go(withStat(query, stat ? undefined : attr.name), stat ? undefined : STATS_ANCHOR)}
            >
              <BarChart3 className="size-4" /> {stat ? "統計値を閉じる" : "統計値"}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
