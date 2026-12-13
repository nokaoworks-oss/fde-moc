"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { AttributeDef } from "@/lib/ontology/schema";
import {
  BLANK,
  inFilter,
  inValuesOf,
  valueChoices,
  withoutFilter,
  type ListQuery,
} from "@/lib/ontology/list-query";

type Item = { value: string; count: number };
type Loaded = { values: Item[]; truncated: boolean };

/**
 * 表計算（Excel）と同じ「値の一覧から選ぶ」フィルター。
 *
 * - 上の欄に打つと、一覧がその文字を含む値に絞られる（検索）。打つと、当てはまる値が全部チェックされる
 * - 一覧のチェックを付け外しして、選んだ値だけに絞る（選択）。値ごとの件数が横に出る
 * - 一覧は **見えてよい行の、ほかの列で絞ったあとの値**（サーバーが返す）。この列の選択を
 *   外しても、外した値が一覧から消えない
 * - すべて選んだ状態で「OK」を押すと、この列の絞り込みを外す（全件と同じ）
 *
 * 一覧に載せる種類数には上限があり（`truncated`）、超えたら、検索で絞ってもらう。
 */
export function ValueFilter({
  type,
  attr,
  query,
  onApply,
}: {
  type: string;
  attr: AttributeDef;
  query: ListQuery;
  onApply: (q: ListQuery) => void;
}) {
  const current = inValuesOf(query, attr.name);
  const [search, setSearch] = useState("");
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 検索欄に触れたら、一覧が変わるたびに「いま出ている値を全部選ぶ」（Excel と同じ）
  const searched = useRef(false);
  const choices = valueChoices(attr);

  // 他の列の絞り込みを、そのまま一覧の URL と同じ書き方で渡す
  const others = query.filters.filter((f) => !(f.attribute === attr.name && f.op === "in"));
  const othersKey = JSON.stringify(others);

  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(
      async () => {
        const sp = new URLSearchParams({ type, attr: attr.name });
        if (search.trim()) sp.set("q", search.trim());
        for (const f of others) sp.append("f", `${f.attribute}:${f.op}:${f.value}`);
        try {
          const res = await fetch(`/api/objects/values?${sp}`, { signal: ctl.signal });
          const body = (await res.json()) as Loaded & { error?: string };
          if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
          setError(null);
          setData(body);
          setSelected(
            !searched.current && current
              ? new Set(current)
              : // 一覧が上限を超えるときは、全部を選んだことにしない（見えない値まで選ぶことになる）
                new Set(body.truncated && !searched.current ? [] : body.values.map((v) => v.value)),
          );
        } catch (e) {
          if ((e as Error).name !== "AbortError") setError((e as Error).message);
        }
      },
      // 初回はすぐ、打っている間は少し待つ
      searched.current ? 250 : 0,
    );
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
    // `others` の中身は othersKey で見る（毎回新しい配列なので）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, attr.name, search, othersKey]);

  const shown = data?.values ?? [];
  const allShown = shown.length > 0 && shown.every((v) => selected.has(v.value));
  const label = (v: string) =>
    v === BLANK ? "(空白)" : (choices?.find((c) => c.value === v)?.label ?? v);

  function toggle(v: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(v)) n.delete(v);
      else n.add(v);
      return n;
    });
  }

  function toggleAll() {
    setSelected((s) => {
      const n = new Set(s);
      for (const v of shown) {
        if (allShown) n.delete(v.value);
        else n.add(v.value);
      }
      return n;
    });
  }

  function apply() {
    if (!data) return;
    // 上限を超えていないなら、いま出ている値だけを数える（外の値を残さない）
    const shownSet = new Set(shown.map((v) => v.value));
    const picked = [...selected].filter((v) => data.truncated || shownSet.has(v));
    const rest = (q: ListQuery) => ({
      ...q,
      filters: q.filters.filter((f) => !(f.attribute === attr.name && f.op === "in")),
    });
    // 全部を選んでいる（検索もしていない）なら、絞り込みなしと同じ → 外す
    if (!data.truncated && !search.trim() && picked.length === shown.length) {
      onApply(rest(query));
      return;
    }
    onApply({ ...rest(query), filters: [...rest(query).filters, inFilter(attr.name, picked)] });
  }

  const hasFilter = Boolean(current);
  // 付けたままの絞り込みを外す（この列の「値の一覧」だけ。条件の入力欄の絞り込みは残す）
  const clear = () => {
    const i = query.filters.findIndex((f) => f.attribute === attr.name && f.op === "in");
    if (i >= 0) onApply(withoutFilter(query, i));
  };

  return (
    <div className="space-y-1.5 px-2 py-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-2 size-3.5 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => {
            searched.current = true;
            setSearch(e.target.value);
          }}
          placeholder="検索（入力で値を絞る）"
          aria-label={`${attr.label}の値を検索`}
          className="h-8 w-full rounded-md border bg-background pl-7 pr-2 text-sm"
        />
      </div>

      <div className="rounded-md border">
        {error ? (
          <p className="p-2 text-xs text-destructive">値の一覧を読めませんでした（{error}）</p>
        ) : !data ? (
          <p className="p-2 text-xs text-muted-foreground">読み込み中…</p>
        ) : shown.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">当てはまる値がありません。</p>
        ) : (
          <>
            <label className="flex cursor-pointer items-center gap-2 border-b px-2 py-1 text-sm hover:bg-accent">
              <input type="checkbox" checked={allShown} onChange={toggleAll} />
              <span className="flex-1">{search.trim() ? "検索結果をすべて選択" : "すべて選択"}</span>
              <span className="text-xs text-muted-foreground">
                {selected.size > 0 && `${selected.size} 選択`}
              </span>
            </label>
            <ul className="max-h-44 overflow-auto py-0.5">
              {shown.map((v) => (
                <li key={v.value === BLANK ? "\u0000blank" : v.value}>
                  <label className="flex cursor-pointer items-center gap-2 px-2 py-0.5 text-sm hover:bg-accent">
                    <input
                      type="checkbox"
                      checked={selected.has(v.value)}
                      onChange={() => toggle(v.value)}
                    />
                    <span className={"min-w-0 flex-1 truncate " + (v.value === BLANK ? "text-muted-foreground" : "")}>
                      {label(v.value)}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">{v.count}</span>
                  </label>
                </li>
              ))}
            </ul>
            {data.truncated && (
              <p className="border-t p-1.5 text-xs text-muted-foreground">
                値が多いため、件数の多い {shown.length} 種類だけを並べています。上の欄で検索すると絞れます。
              </p>
            )}
          </>
        )}
      </div>

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={apply}
          disabled={!data || (selected.size === 0 && shown.length > 0)}
          className="h-8 flex-1 rounded-md border bg-primary text-sm text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          OK
        </button>
        {hasFilter && (
          <button
            type="button"
            onClick={clear}
            className="h-8 flex-1 rounded-md border text-sm hover:bg-accent"
          >
            選択を解除
          </button>
        )}
      </div>
    </div>
  );
}
