"use client";

import { useState } from "react";
import { X, ArrowRight, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StyledSelect } from "@/components/ui/styled-select";

/**
 * 取込ファイルの列を、既存データセットの列に対応づける表。
 *
 * 取込は「合わせにいく」のではなく「食い違いを見せる」。名前で埋まらなかった列を
 * ここで人が決める ―― システムが順番で当てはめると、金額が摘要欄に入ったまま
 * 取り込みが成功してしまう。
 */

export type ColumnMismatch = {
  columns: string[];
  fileColumns: string[];
  pairs: { column: string; from: string | null }[];
  missing: string[];
  extra: string[];
};

const NONE = "";

export function ColumnMappingDialog({
  mismatch,
  fileName,
  busy,
  onApply,
  onClose,
}: {
  mismatch: ColumnMismatch;
  fileName: string;
  busy?: boolean;
  onApply: (mapping: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [map, setMap] = useState<Record<string, string>>(() =>
    Object.fromEntries(mismatch.pairs.map((p) => [p.column, p.from ?? NONE])),
  );

  const taken = new Set(Object.values(map).filter((v) => v !== NONE));
  const unresolved = mismatch.columns.filter((c) => (map[c] ?? NONE) === NONE);
  // 選び直すたびに数え直す。サーバが返した時点の値を出したままにすると、
  // 対応を決めたのに「使われない」と言い続けることになる。
  const unused = mismatch.fileColumns.filter((f) => !taken.has(f));

  const options = (current: string): [string, string][] => [
    [NONE, "— 対応なし（空欄にする）"],
    ...mismatch.fileColumns
      .filter((f) => f === current || !taken.has(f))
      .map((f) => [f, f] as [string, string]),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-auto"
      onClick={onClose}
    >
      <Card className="w-full max-w-2xl my-4" onClick={(e) => e.stopPropagation()}>
        <CardContent className="pt-6 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-medium">列の対応を決めてください</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                「{fileName}」の列名が、いまのデータセットの列と一致しませんでした。
                順番で当てはめると値が別の列に入ってしまうため、ここで対応を決めます。
              </div>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground shrink-0">
              <X className="size-4" />
            </button>
          </div>

          <div className="divide-y rounded border">
            {mismatch.columns.map((col) => {
              const v = map[col] ?? NONE;
              return (
                <div key={col} className="px-3 py-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <span className="text-sm truncate" title={col}>
                    {col}
                  </span>
                  <ArrowRight className="size-3.5 text-muted-foreground" />
                  <StyledSelect
                    value={v}
                    onChange={(next) => setMap((m) => ({ ...m, [col]: next }))}
                    options={options(v)}
                  />
                </div>
              );
            })}
          </div>

          {unused.length > 0 && (
            <p className="text-xs text-muted-foreground">
              ファイルにあって使われない列: {unused.join("、")}
            </p>
          )}

          {unresolved.length > 0 && (
            <p className="text-xs flex items-start gap-1.5 text-amber-600">
              <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
              <span>
                「{unresolved.join("」「")}」は空欄で取り込まれます。
                これでよければそのまま進めてください。
              </span>
            </p>
          )}

          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => onApply(map)}>
              この対応で取り込む
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              やめる
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
