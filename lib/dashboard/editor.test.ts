import { describe, it, expect } from "vitest";
import { toEditorTiles, toDefTiles } from "./editor";
import { dashboardTile } from "@/lib/ontology/schema";

/**
 * 画面で編集した業務アプリを保存し直しても、定義が欠けないこと。
 *
 * ここが緩むと「開いて保存しただけで設定が消える」に戻る。実際、
 *  - 表示件数(limit) は画面が項目を持っていなかったので保存のたびに落ちていた
 *  - パラメータ参照 "$year" は、計算結果を保存し直していたため
 *    そのとき選ばれていた値に焼き付いて、会計年度の切替が効かなくなっていた
 */

const def = dashboardTile.parse({
  id: "t1",
  title: "仕訳帳",
  viz: "table",
  object: "acct_journal",
  columns: ["entry_date", "account_name", "debit"],
  width: "full",
  filter: [{ attribute: "fiscal_year", op: "eq", value: "$year" }],
  sort: [{ attribute: "entry_date", order: "desc" }],
  limit: 20,
});

const formDef = dashboardTile.parse({
  id: "t2",
  title: "仕訳を入力する",
  viz: "form",
  object: "acct_journal",
  columns: [],
  width: "full",
  filter: [],
  form: {
    dataset: "d_x",
    idColumn: "line_id",
    groupColumn: "entry_no",
    groupPrefix: "",
    lineColumn: "line_no",
    header: [{ column: "entry_date", label: "計上日", input: "date", required: true }],
    lines: [
      {
        column: "account_code",
        label: "科目",
        input: "select",
        required: true,
        optionsFrom: {
          dataset: "x_m",
          valueColumn: "account_code",
          labelColumn: "account_name",
          where: [{ attribute: "in_use", op: "eq", value: "yes" }],
        },
      },
      { column: "debit", label: "借方", input: "number" },
      { column: "credit", label: "貸方", input: "number" },
    ],
    balance: { left: "debit", right: "credit" },
  },
});

describe("定義とエディタの往復", () => {
  it("表の設定が欠けない（表示件数・パラメータ参照）", () => {
    expect(toDefTiles(toEditorTiles([def]))).toEqual([def]);
  });

  it("パラメータ参照が値に置き換わらない", () => {
    const back = toDefTiles(toEditorTiles([def]))[0];
    expect(back.filter[0].value).toBe("$year");
  });

  it("伝票入力の設定が丸ごと残る（選択肢の絞り込み・貸借の指定まで）", () => {
    expect(toDefTiles(toEditorTiles([formDef]))).toEqual([formDef]);
  });

  it("数値カードは画面では kpi、定義では stat", () => {
    const stat = dashboardTile.parse({
      id: "t3", title: "件数", viz: "stat", object: "acct_journal",
      columns: [], width: "half", filter: [],
    });
    expect(toEditorTiles([stat])[0].viz).toBe("kpi");
    expect(toDefTiles(toEditorTiles([stat]))).toEqual([stat]);
  });

  it("定義に項目が増えても書き写し漏れが起きない（丸ごと持ち回る）", () => {
    const extra = { ...def, someFutureField: "残るべき" } as unknown as typeof def;
    expect(toDefTiles(toEditorTiles([extra]))[0]).toHaveProperty(
      "someFutureField",
      "残るべき",
    );
  });
});
