"use client";

import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";
import { describeFormula } from "@/lib/datasets/formula";
import type { CalcOp, CompareOpName, FormulaDef, FormulaFn } from "@/lib/ontology/schema";

/**
 * 計算列の式を組み立てる（パイプライン編集と分析ボード解析で共用）。
 *
 * ここは以前「SQL式」という 1 行の入力欄だった。`case when ... then ... end` を
 * 書ける人にしか計算列が作れず、ノーコードを名乗れていなかった。しかも打ち間違えても
 * 保存でき、気づくのはずっとあとの再計算のときだった。
 *
 * 式は木として組み立てる。どの値も「列 / 決まった値 / さらに計算」から選ぶだけなので、
 * SQL を知らなくても作れる。作った式は lib/datasets/formula.ts が SQL に翻訳する。
 */

const KINDS: [FormulaDef["kind"], string][] = [
  ["column", "列の値"],
  ["value", "決まった値"],
  ["calc", "計算（＋−×÷）"],
  ["if", "場合分け"],
  ["concat", "文字をつなぐ"],
  ["fn", "関数"],
];

const CALC_OPS: [CalcOp, string][] = [
  ["+", "＋ 足す"],
  ["-", "− 引く"],
  ["*", "× かける"],
  ["/", "÷ わる"],
  ["//", "÷ わる（整数・端数切捨て）"],
];

const FNS: [FormulaFn, string][] = [
  ["year", "年（日付から）"],
  ["month", "月（日付から）"],
  ["day", "日（日付から）"],
  ["yearMonth", "年月 YYYY-MM（日付から）"],
  ["dateDiffDays", "日数の差（日付2つ）"],
  ["round", "四捨五入"],
  ["abs", "絶対値"],
  ["min", "小さいほう"],
  ["max", "大きいほう"],
  ["length", "文字数"],
];

/** 関数ごとに必要な値の数（不足分は空欄を出す）。 */
const FN_ARITY: Record<FormulaFn, number> = {
  year: 1,
  month: 1,
  day: 1,
  yearMonth: 1,
  dateDiffDays: 2,
  round: 1,
  abs: 1,
  min: 2,
  max: 2,
  length: 1,
};

export const COMPARE_OPS: [CompareOpName, string][] = [
  ["eq", "＝"],
  ["ne", "≠"],
  ["contains", "含む"],
  ["gt", "＞"],
  ["gte", "≧"],
  ["lt", "＜"],
  ["lte", "≦"],
  ["notEmpty", "空でない"],
  ["empty", "空"],
];

/** 値を見ない演算子（右側の入力を出さない）。 */
const NO_VALUE = new Set<CompareOpName>(["empty", "notEmpty"]);

export const emptyFormula = (columns: string[]): FormulaDef => ({
  kind: "column",
  column: columns[0] ?? "",
});

/** 種類を変えたときの初期値。今の式をなるべく引き継ぐ（作り直させない）。 */
function switchKind(kind: FormulaDef["kind"], cur: FormulaDef, columns: string[]): FormulaDef {
  const base = emptyFormula(columns);
  switch (kind) {
    case "column":
      return cur.kind === "column" ? cur : base;
    case "value":
      return { kind: "value", value: "" };
    case "calc":
      return { kind: "calc", op: "+", left: cur, right: base };
    case "concat":
      return { kind: "concat", parts: [cur, { kind: "value", value: "" }] };
    case "if":
      return {
        kind: "if",
        branches: [{ when: [{ left: cur, op: "eq", right: { kind: "value", value: "" } }], then: base }],
        else: base,
      };
    case "fn":
      return { kind: "fn", fn: "year", args: [cur] };
  }
}

const Nested = ({ children }: { children: React.ReactNode }) => (
  <div className="pl-3 border-l space-y-1.5">{children}</div>
);

export function FormulaEditor({
  value,
  columns,
  onChange,
}: {
  value: FormulaDef;
  columns: string[];
  onChange: (f: FormulaDef) => void;
}) {
  const colOpts = columns.map((c) => [c, c] as [string, string]);

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <div className="w-44 shrink-0">
          <StyledSelect
            value={value.kind}
            onChange={(k) => onChange(switchKind(k as FormulaDef["kind"], value, columns))}
            options={KINDS}
          />
        </div>

        {value.kind === "column" && (
          <StyledSelect
            value={value.column}
            onChange={(c) => onChange({ kind: "column", column: c })}
            options={colOpts}
          />
        )}
        {value.kind === "value" && (
          <Input
            value={value.value}
            onChange={(e) => onChange({ kind: "value", value: e.target.value })}
            placeholder="例: 貸方 / 100"
            className="h-9 text-sm"
          />
        )}
        {value.kind === "calc" && (
          <div className="w-56 shrink-0">
            <StyledSelect
              value={value.op}
              onChange={(op) => onChange({ ...value, op: op as CalcOp })}
              options={CALC_OPS}
            />
          </div>
        )}
        {value.kind === "fn" && (
          <StyledSelect
            value={value.fn}
            onChange={(fn) => {
              const next = fn as FormulaFn;
              const need = FN_ARITY[next];
              const args = [...value.args];
              while (args.length < need) args.push(emptyFormula(columns));
              onChange({ kind: "fn", fn: next, args: args.slice(0, Math.max(need, 1)) });
            }}
            options={FNS}
          />
        )}
      </div>

      {value.kind === "calc" && (
        <Nested>
          <FormulaEditor
            value={value.left}
            columns={columns}
            onChange={(l) => onChange({ ...value, left: l })}
          />
          <FormulaEditor
            value={value.right}
            columns={columns}
            onChange={(r) => onChange({ ...value, right: r })}
          />
        </Nested>
      )}

      {value.kind === "concat" && (
        <Nested>
          {value.parts.map((p, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <div className="flex-1">
                <FormulaEditor
                  value={p}
                  columns={columns}
                  onChange={(np) =>
                    onChange({ ...value, parts: value.parts.map((x, j) => (j === i ? np : x)) })
                  }
                />
              </div>
              {value.parts.length > 1 && (
                <button
                  onClick={() =>
                    onChange({ ...value, parts: value.parts.filter((_, j) => j !== i) })
                  }
                  className="mt-1.5 text-muted-foreground hover:text-destructive"
                  aria-label="外す"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          <AddButton
            label="つなぐものを追加"
            onClick={() =>
              onChange({ ...value, parts: [...value.parts, { kind: "value", value: "" }] })
            }
          />
        </Nested>
      )}

      {value.kind === "fn" && (
        <Nested>
          {value.args.map((a, i) => (
            <FormulaEditor
              key={i}
              value={a}
              columns={columns}
              onChange={(na) =>
                onChange({ ...value, args: value.args.map((x, j) => (j === i ? na : x)) })
              }
            />
          ))}
        </Nested>
      )}

      {value.kind === "if" && (
        <Nested>
          {value.branches.map((b, bi) => (
            <div key={bi} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {bi === 0 ? "もし…なら" : "そうでなく…なら"}
                </span>
                {value.branches.length > 1 && (
                  <button
                    onClick={() =>
                      onChange({ ...value, branches: value.branches.filter((_, j) => j !== bi) })
                    }
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="この場合を外す"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              {b.when.map((w, wi) => {
                const setWhen = (nw: typeof w) =>
                  onChange({
                    ...value,
                    branches: value.branches.map((x, j) =>
                      j === bi ? { ...x, when: x.when.map((y, k) => (k === wi ? nw : y)) } : x,
                    ),
                  });
                return (
                  <div key={wi} className="rounded border px-2 py-1.5 space-y-1.5">
                    <FormulaEditor
                      value={w.left}
                      columns={columns}
                      onChange={(l) => setWhen({ ...w, left: l })}
                    />
                    <div className="flex gap-2">
                      <div className="w-44 shrink-0">
                        <StyledSelect
                          value={w.op}
                          onChange={(op) => setWhen({ ...w, op: op as CompareOpName })}
                          options={COMPARE_OPS}
                        />
                      </div>
                      {b.when.length > 1 && (
                        <button
                          onClick={() =>
                            onChange({
                              ...value,
                              branches: value.branches.map((x, j) =>
                                j === bi
                                  ? { ...x, when: x.when.filter((_, k) => k !== wi) }
                                  : x,
                              ),
                            })
                          }
                          className="text-muted-foreground hover:text-destructive"
                          aria-label="この条件を外す"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                    {!NO_VALUE.has(w.op) && (
                      <FormulaEditor
                        value={w.right}
                        columns={columns}
                        onChange={(r) => setWhen({ ...w, right: r })}
                      />
                    )}
                  </div>
                );
              })}
              <AddButton
                label="条件を追加（すべてに当てはまるとき）"
                onClick={() =>
                  onChange({
                    ...value,
                    branches: value.branches.map((x, j) =>
                      j === bi
                        ? {
                            ...x,
                            when: [
                              ...x.when,
                              {
                                left: emptyFormula(columns),
                                op: "eq" as CompareOpName,
                                right: { kind: "value" as const, value: "" },
                              },
                            ],
                          }
                        : x,
                    ),
                  })
                }
              />
              <div className="text-xs text-muted-foreground">この値にする</div>
              <FormulaEditor
                value={b.then}
                columns={columns}
                onChange={(t) =>
                  onChange({
                    ...value,
                    branches: value.branches.map((x, j) => (j === bi ? { ...x, then: t } : x)),
                  })
                }
              />
            </div>
          ))}
          <AddButton
            label="別の場合を追加"
            onClick={() =>
              onChange({
                ...value,
                branches: [
                  ...value.branches,
                  {
                    when: [
                      {
                        left: emptyFormula(columns),
                        op: "eq" as CompareOpName,
                        right: { kind: "value" as const, value: "" },
                      },
                    ],
                    then: emptyFormula(columns),
                  },
                ],
              })
            }
          />
          <div className="text-xs text-muted-foreground">どれにも当てはまらないとき</div>
          <FormulaEditor
            value={value.else}
            columns={columns}
            onChange={(e) => onChange({ ...value, else: e })}
          />
        </Nested>
      )}
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1 text-xs text-primary hover:opacity-70"
    >
      <Plus className="size-3.5" />
      {label}
    </button>
  );
}

/** 計算列の 1 ステップ（列名＋式）。パイプライン編集と分析ボードで共用。 */
export function ComputeEditor({
  name,
  formula,
  columns,
  onChange,
}: {
  name: string;
  formula: FormulaDef;
  columns: string[];
  onChange: (next: { name: string; formula: FormulaDef }) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[12rem_1fr] sm:items-center">
        <div>
          <div className="text-xs text-muted-foreground mb-1">新しい列名</div>
          <Input
            value={name}
            onChange={(e) => onChange({ name: e.target.value, formula })}
            placeholder="例: 税抜金額"
            className="h-9"
          />
        </div>
        <div className="text-xs text-muted-foreground sm:pt-5 truncate" title={describeFormula(formula)}>
          {describeFormula(formula)}
        </div>
      </div>
      <div>
        <div className="text-xs text-muted-foreground mb-1">計算のしかた</div>
        <FormulaEditor
          value={formula}
          columns={columns}
          onChange={(f) => onChange({ name, formula: f })}
        />
      </div>
    </div>
  );
}
