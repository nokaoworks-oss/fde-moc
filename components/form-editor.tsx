"use client";

import { useMemo, useState } from "react";
import { X, Check, AlertTriangle, Settings2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StyledSelect } from "@/components/ui/styled-select";
import { ConditionEditor } from "@/components/condition-editor";
import type { ConditionDef, TileForm } from "@/lib/ontology/schema";

/**
 * 明細入力フォームの設定（列の振り分け表）。
 *
 * **ドメインの語を使わない。** 以前は「伝票」と呼んでいたが会計の語で、
 * 防災・福祉の利用者には通じない。この部品が扱うのは「共通欄 1 つ＋明細 N 行」
 * という**形**だけで、何を入れるかは中のデータの話。
 *
 * これまで、業務アプリの「データを入れる部分」だけが定義の手書きでしか作れなかった。
 * 見る画面は誰でも作れて、入れる画面は作った本人しか作れない ―― ノーコードを
 * 名乗る以上、そこに線を引いてはいけない。
 *
 * 形は「データセットの列を1行ずつ、どの役割に使うか決める」。オブジェクト化の
 * 画面（列→属性の対応づけ）と同じ形なので、操作の学び直しが要らない。
 */

export type DatasetMeta = {
  id: string;
  name: string;
  columns: { name: string; type?: string }[];
  pipelineId?: string;
};

/** 列の役割。フォームはこの割り当てだけで組み立てられる。 */
type Role = "none" | "group" | "id" | "line" | "header" | "detail";

const ROLES: [Role, string][] = [
  ["none", "使わない"],
  ["header", "共通欄（全行に同じ値）"],
  ["detail", "明細の入力欄"],
  ["group", "まとめ番号（自動採番）"],
  ["id", "行ID（自動採番）"],
  ["line", "行番号（自動採番）"],
];

const INPUTS: [string, string][] = [
  ["text", "文字"],
  ["number", "数値"],
  ["date", "日付"],
  ["select", "選択肢"],
];

/** 列ごとの設定（画面が扱う形）。保存時に TileForm へ畳む。 */
type Row = {
  column: string;
  role: Role;
  label: string;
  input: string;
  required: boolean;
  optionsFrom?: {
    dataset: string;
    valueColumn: string;
    labelColumn: string;
    where: ConditionDef[];
  };
};

/** 既存の設定を列の一覧に展開する（未設定なら全列「使わない」から始める）。 */
function toRows(form: TileForm | undefined, columns: { name: string; type?: string }[]): Row[] {
  const byCol = new Map<string, Row>();
  for (const c of columns)
    byCol.set(c.name, {
      column: c.name,
      role: "none",
      label: c.name,
      input: c.type === "number" ? "number" : c.type === "date" ? "date" : "text",
      required: false,
    });
  if (form) {
    const set = (col: string, patch: Partial<Row>) => {
      const cur = byCol.get(col);
      if (cur) byCol.set(col, { ...cur, ...patch });
    };
    set(form.groupColumn, { role: "group" });
    set(form.idColumn, { role: "id" });
    if (form.lineColumn) set(form.lineColumn, { role: "line" });
    for (const [role, fields] of [
      ["header", form.header],
      ["detail", form.lines],
    ] as const)
      for (const f of fields)
        set(f.column, {
          role,
          label: f.label,
          input: f.input,
          required: f.required,
          optionsFrom: f.optionsFrom
            ? { ...f.optionsFrom, where: f.optionsFrom.where ?? [] }
            : undefined,
        });
  }
  return [...byCol.values()];
}

/** 列の割り当てを設定に畳む。足りないものは呼び出し側で弾く。 */
function toForm(
  dataset: string,
  rows: Row[],
  prefix: string,
  balance: { left: string; right: string } | undefined,
): TileForm | null {
  const one = (r: Role) => rows.find((x) => x.role === r)?.column;
  const group = one("group");
  const id = one("id");
  const field = (r: Row) => ({
    column: r.column,
    label: r.label || r.column,
    input: r.input as "text" | "number" | "date" | "select",
    required: r.required,
    ...(r.input === "select" && r.optionsFrom ? { optionsFrom: r.optionsFrom } : {}),
  });
  const lines = rows.filter((r) => r.role === "detail").map(field);
  if (!group || !id || lines.length === 0) return null;
  return {
    dataset,
    idColumn: id,
    groupColumn: group,
    groupPrefix: prefix,
    lineColumn: one("line"),
    header: rows.filter((r) => r.role === "header").map(field),
    lines,
    balance,
  };
}

export function FormEditor({
  value,
  datasets,
  onSave,
  onClose,
}: {
  value: TileForm | undefined;
  datasets: DatasetMeta[];
  onSave: (form: TileForm) => void;
  onClose: () => void;
}) {
  // 書き込み先は取込元データセットのみ（派生は計算結果なので書き込めない）
  const sources = useMemo(() => datasets.filter((d) => d.pipelineId === undefined), [datasets]);
  const [dataset, setDataset] = useState(value?.dataset ?? sources[0]?.id ?? "");
  const meta = sources.find((d) => d.id === dataset);
  const [rows, setRows] = useState<Row[]>(() => toRows(value, meta?.columns ?? []));
  const [prefix, setPrefix] = useState(value?.groupPrefix ?? "");
  const [balance, setBalance] = useState(value?.balance);
  const [openOptions, setOpenOptions] = useState<string | null>(null);

  function pickDataset(id: string) {
    setDataset(id);
    const m = sources.find((d) => d.id === id);
    setRows(toRows(id === value?.dataset ? value : undefined, m?.columns ?? []));
    setBalance(undefined);
  }

  const patch = (col: string, p: Partial<Row>) =>
    setRows((rs) =>
      rs.map((r) => {
        if (r.column !== col) return r;
        const next = { ...r, ...p };
        // 単数の役割（まとめ番号・行ID・行番号）は付け替える
        return next;
      }),
    );

  function setRole(col: string, role: Role) {
    setRows((rs) =>
      rs.map((r) => {
        if (r.column === col) return { ...r, role };
        // まとめ番号・行ID・行番号は 1 列ずつ。他に付いていたら外す
        if (role !== "none" && ["group", "id", "line"].includes(role) && r.role === role)
          return { ...r, role: "none" };
        return r;
      }),
    );
  }

  const detail = rows.filter((r) => r.role === "detail");
  const numericDetail = detail.filter((r) => r.input === "number");
  const built = toForm(dataset, rows, prefix, balance);

  const problems: string[] = [];
  if (!dataset) problems.push("書き込み先のデータセットを選んでください");
  if (!rows.some((r) => r.role === "group")) problems.push("まとめ番号にする列を決めてください");
  if (!rows.some((r) => r.role === "id")) problems.push("行IDにする列を決めてください");
  if (detail.length === 0) problems.push("明細の入力欄を1つ以上決めてください");
  if (balance && (!balance.left || !balance.right))
    problems.push("金額が一致しているか確かめる2列を選んでください");

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-auto"
      onClick={onClose}
    >
      <Card className="w-full max-w-3xl my-4" onClick={(e) => e.stopPropagation()}>
        <CardContent className="pt-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">明細入力の設定</div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>

          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">
              どのデータセットに書き込むか（取込元のみ。計算結果には書き込めません）
            </span>
            <StyledSelect
              value={dataset}
              onChange={pickDataset}
              options={sources.map((d) => [d.id, `${d.name}（${d.columns.length}列）`])}
            />
          </div>

          {meta && (
            <>
              <div className="rounded border overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-muted-foreground">
                      <th className="px-2 py-1.5 text-left font-medium">列</th>
                      <th className="px-2 py-1.5 text-left font-medium w-44">使い方</th>
                      <th className="px-2 py-1.5 text-left font-medium">画面に出す名前</th>
                      <th className="px-2 py-1.5 text-left font-medium w-24">入力</th>
                      <th className="px-2 py-1.5 text-left font-medium w-14">必須</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const editable = r.role === "header" || r.role === "detail";
                      return (
                        <tr key={r.column} className="border-b last:border-0 align-top">
                          <td className="px-2 py-1.5 font-mono whitespace-nowrap">{r.column}</td>
                          <td className="px-1 py-1">
                            <StyledSelect
                              value={r.role}
                              onChange={(v) => setRole(r.column, v as Role)}
                              options={ROLES}
                              className="h-8 text-xs"
                            />
                          </td>
                          <td className="px-1 py-1">
                            {editable ? (
                              <Input
                                value={r.label}
                                onChange={(e) => patch(r.column, { label: e.target.value })}
                                className="h-8 text-xs"
                              />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-1 py-1">
                            {editable ? (
                              <StyledSelect
                                value={r.input}
                                onChange={(v) => patch(r.column, { input: v })}
                                options={INPUTS}
                                className="h-8 text-xs"
                              />
                            ) : (
                              <span className="text-muted-foreground">自動</span>
                            )}
                          </td>
                          <td className="px-1 py-1 text-center">
                            {editable && (
                              <input
                                type="checkbox"
                                checked={r.required}
                                onChange={(e) => patch(r.column, { required: e.target.checked })}
                                className="size-3.5 align-middle"
                              />
                            )}
                          </td>
                          <td className="px-1 py-1">
                            {editable && r.input === "select" && (
                              <button
                                onClick={() =>
                                  setOpenOptions(openOptions === r.column ? null : r.column)
                                }
                                className={
                                  "text-muted-foreground hover:text-foreground " +
                                  (r.optionsFrom ? "text-primary" : "")
                                }
                                title="選択肢の元になるマスタを設定します"
                              >
                                <Settings2 className="size-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {openOptions && (
                <OptionsPanel
                  row={rows.find((r) => r.column === openOptions)!}
                  datasets={datasets}
                  onChange={(o) => patch(openOptions, { optionsFrom: o })}
                  onClose={() => setOpenOptions(null)}
                />
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1">
                  <span className="text-xs text-muted-foreground">
                    まとめ番号の接頭辞（空なら数字だけ）
                  </span>
                  <Input
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="例: V"
                    className="h-9 text-sm"
                  />
                </label>
                <div className="grid gap-1">
                  <span className="text-xs text-muted-foreground">
                    2 つの列の合計が一致することを確かめる（不要なら「使わない」）
                  </span>
                  <div className="flex items-center gap-1">
                    <StyledSelect
                      value={balance?.left ?? ""}
                      onChange={(v) =>
                        setBalance(v ? { left: v, right: balance?.right ?? "" } : undefined)
                      }
                      options={[
                        ["", "使わない"],
                        ...numericDetail.map((r) => [r.column, r.label] as [string, string]),
                      ]}
                      className="h-9 text-xs"
                    />
                    <span className="text-muted-foreground text-xs shrink-0">＝</span>
                    <StyledSelect
                      value={balance?.right ?? ""}
                      onChange={(v) => setBalance({ left: balance?.left ?? "", right: v })}
                      options={[
                        ["", "—"],
                        ...numericDetail.map((r) => [r.column, r.label] as [string, string]),
                      ]}
                      disabled={!balance?.left}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {problems.length > 0 && (
            <div className="text-xs text-destructive space-y-0.5">
              {problems.map((p) => (
                <div key={p} className="inline-flex items-center gap-1">
                  <AlertTriangle className="size-3.5" />
                  {p}
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <Button size="sm" disabled={!built} onClick={() => built && onSave(built)}>
              <Check className="size-4" />
              この内容にする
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

/** 選択肢の元になるマスタの設定（どの列を値に使い、どの行を出すか）。 */
function OptionsPanel({
  row,
  datasets,
  onChange,
  onClose,
}: {
  row: Row;
  datasets: DatasetMeta[];
  onChange: (o: Row["optionsFrom"]) => void;
  onClose: () => void;
}) {
  const cur = row.optionsFrom;
  const master = datasets.find((d) => d.id === cur?.dataset);
  const cols: [string, string][] = (master?.columns ?? []).map((c) => [c.name, c.name]);

  return (
    <div className="rounded border bg-muted/20 p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">「{row.label}」の選択肢</span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="size-3.5" />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="grid gap-1">
          <span className="text-[10px] text-muted-foreground">どのマスタから</span>
          <StyledSelect
            value={cur?.dataset ?? ""}
            onChange={(v) => {
              const m = datasets.find((d) => d.id === v);
              onChange(
                v
                  ? {
                      dataset: v,
                      valueColumn: m?.columns[0]?.name ?? "",
                      labelColumn: m?.columns[1]?.name ?? m?.columns[0]?.name ?? "",
                      where: [],
                    }
                  : undefined,
              );
            }}
            options={[["", "選択肢なし"], ...datasets.map((d) => [d.id, d.name] as [string, string])]}
            className="h-8 text-xs"
          />
        </label>
        <label className="grid gap-1">
          <span className="text-[10px] text-muted-foreground">保存する値の列</span>
          <StyledSelect
            value={cur?.valueColumn ?? ""}
            onChange={(v) => cur && onChange({ ...cur, valueColumn: v })}
            options={cols}
            disabled={!cur}
            className="h-8 text-xs"
          />
        </label>
        <label className="grid gap-1">
          <span className="text-[10px] text-muted-foreground">画面に見せる列</span>
          <StyledSelect
            value={cur?.labelColumn ?? ""}
            onChange={(v) => cur && onChange({ ...cur, labelColumn: v })}
            options={cols}
            disabled={!cur}
            className="h-8 text-xs"
          />
        </label>
      </div>
      {cur && (
        <div className="grid gap-1">
          <span className="text-[10px] text-muted-foreground">
            選択肢に出す行の条件（小計行や使わないコードを外す）
          </span>
          <ConditionEditor
            conditions={cur.where}
            onChange={(w) => onChange({ ...cur, where: w })}
            fields={(master?.columns ?? []).map((c) => ({ name: c.name, label: c.name }))}
            emptyHint="条件なし＝すべての行が選択肢に出ます"
          />
        </div>
      )}
    </div>
  );
}
