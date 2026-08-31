"use client";

import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";
import type { ConditionDef } from "@/lib/ontology/schema";

/**
 * 条件の編集（画面横断の共通部品）。
 *
 * 「この列がこの値のとき」を宣言する形は、絞り込み・選択肢の限定・データの妥当性検証で
 * まったく同じなので、UI も 1 つにする。書式は lib/ontology/schema.ts の condition、
 * 意味は lib/ontology/filter.ts の compare が唯一の定義（JS でも SQL でも同じ結果になる）。
 *
 * 使う場所:
 *  - 伝票入力フォームの「選択肢に出す行の条件」（小計行・廃止コードを外す）
 *  - データの妥当性検証ルールの「疑わしいとみなす条件」
 */

export type Field = { name: string; label: string };

const OPS: [ConditionDef["op"], string][] = [
  ["eq", "＝ と等しい"],
  ["ne", "≠ と異なる"],
  ["contains", "を含む"],
  ["gt", "＞ より大きい"],
  ["gte", "≧ 以上"],
  ["lt", "＜ より小さい"],
  ["lte", "≦ 以下"],
  ["notEmpty", "入力あり"],
  ["empty", "空欄"],
];

/** 値を取らない演算子（右辺の入力欄を出さない）。 */
const NO_VALUE = new Set<ConditionDef["op"]>(["empty", "notEmpty"]);

export function ConditionEditor({
  conditions,
  onChange,
  fields,
  /** 値の代わりに別の項目と比べられるようにする（納期 < 受注日 のような整合性）。 */
  allowFieldCompare = false,
  addLabel = "＋ 条件を追加",
  emptyHint,
}: {
  conditions: ConditionDef[];
  onChange: (next: ConditionDef[]) => void;
  fields: Field[];
  allowFieldCompare?: boolean;
  addLabel?: string;
  emptyHint?: string;
}) {
  const patch = (i: number, p: Partial<ConditionDef>) =>
    onChange(conditions.map((c, j) => (j === i ? { ...c, ...p } : c)));

  const fieldOptions: [string, string][] = fields.map((f) => [f.name, f.label || f.name]);

  return (
    <div className="grid gap-1.5">
      {conditions.length === 0 && emptyHint && (
        <p className="text-xs text-muted-foreground">{emptyHint}</p>
      )}
      {conditions.map((c, i) => {
        const takesValue = !NO_VALUE.has(c.op);
        return (
          <div key={i} className="flex flex-wrap items-center gap-1">
            <StyledSelect
              value={c.attribute}
              onChange={(v) => patch(i, { attribute: v })}
              options={fieldOptions}
              className="h-8 w-auto min-w-32 flex-1 text-xs"
            />
            <StyledSelect
              value={c.op}
              onChange={(v) =>
                patch(i, {
                  op: v as ConditionDef["op"],
                  // 値を取らない演算子へ切り替えたら、残っていた値を消す
                  ...(NO_VALUE.has(v as ConditionDef["op"])
                    ? { value: "", valueAttribute: undefined }
                    : {}),
                })
              }
              options={OPS}
              className="h-8 w-auto min-w-28 text-xs"
            />
            {takesValue &&
              (allowFieldCompare && c.valueAttribute !== undefined ? (
                <StyledSelect
                  value={c.valueAttribute}
                  onChange={(v) => patch(i, { valueAttribute: v })}
                  options={fieldOptions}
                  className="h-8 w-auto min-w-32 flex-1 text-xs"
                />
              ) : (
                <Input
                  value={c.value}
                  onChange={(e) => patch(i, { value: e.target.value })}
                  placeholder="値"
                  className="h-8 min-w-24 flex-1 text-xs"
                />
              ))}
            {takesValue && allowFieldCompare && (
              <button
                onClick={() =>
                  patch(i, {
                    valueAttribute:
                      c.valueAttribute === undefined ? (fields[0]?.name ?? "") : undefined,
                    value: "",
                  })
                }
                className="text-[10px] text-muted-foreground hover:text-foreground underline underline-offset-2 whitespace-nowrap"
                title="値と比べるか、別の項目と比べるかを切り替えます"
              >
                {c.valueAttribute === undefined ? "項目と比較" : "値と比較"}
              </button>
            )}
            <button
              onClick={() => onChange(conditions.filter((_, j) => j !== i))}
              className="text-muted-foreground hover:text-destructive"
              aria-label="条件を削除"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
      <button
        onClick={() =>
          onChange([...conditions, { attribute: fields[0]?.name ?? "", op: "eq", value: "" }])
        }
        className="text-xs text-primary text-left hover:underline disabled:opacity-40"
        disabled={fields.length === 0}
      >
        {addLabel}
      </button>
    </div>
  );
}
