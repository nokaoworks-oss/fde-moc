"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

/**
 * 「選んでから中身を出す」ための共通部品。
 *
 * **画面を開いた時点で全部を並べない。** 項目が増えるほど、画面は
 * 「何ができるか」ではなく「何があるか」で埋まる。型が 50 個ある作業空間で
 * 業務を 1 つ直したいだけなのに、縦に数千ピクセル流れることになる。
 * 選ぶところはたたんでおき、選んだ 1 つだけを開く。
 *
 * **件数は必ず出す。** たたむと「全部でいくつあるか」が見えなくなり、
 * 配り忘れに気づけない（一覧画面で「全 N 件のうち M 件」を出すのと同じ理由）。
 *
 * ここに置いてあるのは 3 つだけ:
 * - `SelectOne`  1 つ選ぶ（選んだものの中身は呼び出し側が描く）
 * - `MultiSelect` 複数選ぶ（チェック付きのドロップダウン）
 * - `AutoSubmitSelect` server component の画面用。URL を変えて選ぶ
 */

/** 選択肢が多いと目で探せない。この数を超えたら検索欄を出す。 */
const SEARCHABLE_FROM = 8;

export type PickerOption = { value: string; label: string };

/**
 * 1 つ選ぶ。**中身は呼び出し側が描く** ―― 何を出すかは画面ごとに違う。
 *
 * `count` は選択肢の総数。たたんだときに見えなくなるので、ここで必ず見せる。
 */
export function SelectOne({
  label,
  value,
  options,
  onChange,
  emptyLabel = "選んでください",
  className,
}: {
  label: string;
  value: string;
  options: PickerOption[];
  onChange: (v: string) => void;
  emptyLabel?: string;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-wrap items-center gap-2 text-sm", className)}>
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 min-w-56 max-w-full rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{emptyLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="text-xs text-muted-foreground">全 {options.length} 件</span>
    </label>
  );
}

/**
 * 押すと中身が出る入れ物。`<select>` で表せないものはこれを使う。
 *
 * `<details>` なので JS が無くても開閉する。外を押したら閉じる ――
 * 開きっぱなしだと、下にある別のカードが隠れて「消えた」と見える。
 */
export function Dropdown({
  summary,
  children,
  className,
  panelClassName,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  panelClassName?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      const el = ref.current;
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) el.open = false;
    }
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, []);
  return (
    <details ref={ref} className={cn("relative", className)}>
      <summary className="cursor-pointer list-none marker:content-none">{summary}</summary>
      <div
        className={cn(
          "absolute z-20 mt-1 max-h-72 overflow-auto rounded-md border bg-card p-1 shadow-md",
          panelClassName,
        )}
      >
        {children}
      </div>
    </details>
  );
}

/** ドロップダウンの中の 1 行。選択肢・書き出し先など、押せるものに使う。 */
export const DROPDOWN_ITEM =
  "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent";

/**
 * 複数選ぶ。たたんだときは **件数と、選んだものの名前だけ**を出す。
 *
 * 選択肢を押しても閉じない（続けて選べる）。
 */
export function MultiSelect({
  label,
  options,
  value,
  onChange,
  emptyLabel = "（配っていません）",
}: {
  label: string;
  options: PickerOption[];
  value: string[];
  onChange: (next: string[]) => void;
  emptyLabel?: string;
}) {
  const [q, setQ] = useState("");

  const chosen = options.filter((o) => value.includes(o.value));
  const shown = q
    ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()))
    : options;

  function toggle(v: string) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }

  return (
    <div className="flex flex-wrap items-start gap-2 text-sm">
      <span className="pt-1.5 text-muted-foreground">{label}</span>
      <Dropdown
        className="min-w-0 flex-1"
        panelClassName="w-full"
        summary={
          <span className="flex items-center gap-2 rounded-md border bg-background px-2 py-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {chosen.length === 0 ? (
                <span className="text-muted-foreground">{emptyLabel}</span>
              ) : (
                chosen.map((o) => o.label).join("、")
              )}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {chosen.length} / {options.length}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </span>
        }
      >
        {options.length >= SEARCHABLE_FROM && (
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="絞り込む…"
            className="mb-1 h-8 text-sm"
          />
        )}
        {shown.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">見つかりません</p>
        )}
        {shown.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              onClick={() => toggle(o.value)}
              className={cn(DROPDOWN_ITEM, on && "font-medium")}
            >
              <Check className={cn("size-4 shrink-0", on ? "opacity-100" : "opacity-0")} />
              <span className="min-w-0 truncate">{o.label}</span>
            </button>
          );
        })}
      </Dropdown>
    </div>
  );
}

/**
 * server component の画面で 1 つ選ぶ。**URL を変える**ので、戻るも共有も効く。
 *
 * JS が無くても動く ―― 選んでから「開く」を押せばふつうの GET になる
 * （`?rows=` の「さらに見る」を素の link にしてあるのと同じ構え）。
 * JS があるときは選んだ時点で送るので、ボタンは押さなくてよい。
 */
export function AutoSubmitSelect({
  name,
  value,
  options,
  emptyLabel = "選んでください",
}: {
  name: string;
  value: string;
  options: PickerOption[];
  emptyLabel?: string;
}) {
  return (
    <>
      {/* `defaultValue` は最初の 1 回しか効かない。URL が別の経路（図のノードを押す等）で
          変わったときに選択欄だけ古いままになるので、値が変わったら作り直す。
          `autoComplete="off"` は、戻るでブラウザが「離れる直前に選んでいた値」を
          復元して、URL が示す値を上書きするのを止める。
          制御にしないのは、JS 無しでも form が動くようにするため。 */}
      <select
        key={value}
        name={name}
        defaultValue={value}
        autoComplete="off"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-9 min-w-56 max-w-full rounded-md border bg-background px-2 text-sm"
      >
        <option value="">{emptyLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="h-9 rounded-md border px-3 text-sm">
          開く
        </button>
      </noscript>
    </>
  );
}
