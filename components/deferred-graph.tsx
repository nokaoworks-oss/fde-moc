"use client";

import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StyledSelect } from "@/components/ui/styled-select";

/**
 * 図のキャンバスを「**枠だけ先に出して、中身は選んでから描く**」ための共通部品。
 *
 * **このファイルから `@xyflow/react` を import してはいけない。** import した時点で
 * 図のライブラリ（約 200KB）が画面を開いた瞬間に読まれ、遅延の意味がなくなる。
 * 各画面の包み（`*-graph-panel.tsx`）が `next/dynamic` で本体を呼び、
 * 選ばれて初めて読み込む。枠は常に出るので、選んでも画面が飛び跳ねない。
 *
 * なぜ枠を先に出すか: 読み込みに時間がかかる間、画面に何も出ないと
 * 「押したのに反応していない」と受け取られる（実測で dev 5〜9 秒）。
 */

/** 枠の高さ。3 画面で揃える（選択前後で高さが変わらないように 1 か所で持つ）。 */
export const GRAPH_HEIGHT = "h-[360px]";

/**
 * 一覧の上に添える図の高さ（オントロジーの関係図）。主役は下の表なので、
 * 図は半分にして、表が画面に入るようにする。
 */
export const COMPACT_GRAPH_HEIGHT = "h-[180px]";

export function GraphCanvas({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative rounded-lg border overflow-hidden bg-muted/10",
        GRAPH_HEIGHT,
        className,
      )}
    >
      {children}
    </div>
  );
}

/** キャンバスの中央に出す案内。未選択・読み込み中・配られていない、で使い回す。 */
export function GraphCanvasMessage({
  title,
  hint,
}: {
  title: string;
  hint?: string;
}) {
  return (
    <div className="absolute inset-0 grid place-items-center p-6">
      <div className="max-w-sm space-y-1.5 text-center">
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

/**
 * 「選ぶ行」＋キャンバス。`value` が空のうちは `children` を**置かない**ので、
 * `next/dynamic` で包まれた本体は読み込まれない（React 要素を作るだけでは
 * コンポーネントは動かず、chunk も取りに行かない）。
 */
export function DeferredGraph({
  label,
  placeholder,
  options,
  value,
  onChange,
  prompt,
  promptHint,
  children,
  extra,
}: {
  label: string;
  placeholder: string;
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
  prompt: string;
  promptHint?: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
        <StyledSelect
          value={value}
          onChange={onChange}
          options={[["", placeholder], ...options]}
          className="max-w-xs"
        />
        {extra}
      </div>
      {value ? (
        children
      ) : (
        <GraphCanvas>
          <GraphCanvasMessage title={prompt} hint={promptHint} />
        </GraphCanvas>
      )}
    </div>
  );
}

/** `next/dynamic` の `loading:` に渡す枠。読み込み中も高さが変わらない。 */
export function GraphCanvasLoading({ className }: { className?: string }) {
  return (
    <GraphCanvas className={className}>
      <GraphCanvasMessage title="図を読み込んでいます…" />
    </GraphCanvas>
  );
}
