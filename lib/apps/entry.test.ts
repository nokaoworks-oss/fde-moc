import { describe, expect, it } from "vitest";
import type { RowChange } from "@/lib/datasets/history";
import {
  IMPORT_KEY,
  deriveMeta,
  entrySetupWarnings,
  entryTargetsOf,
  kindForColumn,
  layoutFields,
  replaceWarning,
  replacingConnections,
} from "./entry";

const app = (id: string, purpose: "view" | "entry", dataset?: string) => ({
  id,
  title: `アプリ${id}`,
  purpose,
  entry: dataset ? { dataset, key: { mode: "column" as const } } : undefined,
});

describe("入力先にしている業務アプリ", () => {
  it("登録アプリで、そのデータセットを入力先にしているものだけ", () => {
    const apps = [app("a", "entry", "ds1"), app("b", "entry", "ds2"), app("c", "view")];
    expect(entryTargetsOf(apps, "ds1")).toEqual([{ id: "a", title: "アプリa" }]);
    expect(entryTargetsOf(apps, "none")).toEqual([]);
  });
});

describe("全置換の注意", () => {
  const conn = (id: string, dataset: string, transaction: "replace" | "append" | "merge", source = true) => ({
    id,
    label: `接続${id}`,
    dataset,
    transaction,
    source: source ? ({} as never) : undefined,
  });

  it("名前が同じで、取込元があり、全置換のものだけ拾う", () => {
    const list = [conn("1", "台帳", "replace"), conn("2", "台帳", "merge"), conn("3", "他", "replace"), conn("4", "台帳", "replace", false)];
    expect(replacingConnections(list as never, "台帳")).toEqual([{ id: "1", label: "接続1" }]);
  });

  it("入力先でなければ注意は要らず、入力先なら取り消せないことを言う", () => {
    expect(replaceWarning("台帳", [])).toBeNull();
    const w = replaceWarning("台帳", [{ id: "a", title: "受付" }]);
    expect(w).toMatch(/「受付」/);
    expect(w).toMatch(/取り消せません/);
  });

  it("作成時の注意は、全置換の接続があるときだけ", () => {
    expect(entrySetupWarnings("台帳", [])).toEqual([]);
    expect(entrySetupWarnings("台帳", [{ id: "1", label: "毎晩" }])[0]).toMatch(/「毎晩」/);
  });
});

describe("項目の自動配置", () => {
  it("列の型から項目の種類を決める", () => {
    expect(kindForColumn("number").kind).toBe("number");
    expect(kindForColumn("date").kind).toBe("date");
    expect(kindForColumn("string").kind).toBe("text");
    expect(kindForColumn("boolean")).toEqual({ kind: "dropdown", options: ["true", "false"] });
  });

  const cols = [
    { name: "番号", type: "string" as const },
    { name: "氏名", type: "string" as const },
    { name: "年齢", type: "number" as const },
  ];

  it("列の並びのまま、自動採番の主キーはレコード番号（結びつけない）", () => {
    const out = layoutFields(cols, "番号", "auto");
    expect(out.map((f) => f.field.kind)).toEqual(["recordNo", "text", "number"]);
    expect(out[0].field.column).toBeUndefined();
    expect(out[1].field.column).toBe("氏名");
  });

  it("業務キーなら主キーも必須の入力欄になる", () => {
    const out = layoutFields(cols, "番号", "column");
    expect(out[0].field).toMatchObject({ kind: "text", column: "番号", required: true });
  });
});

describe("作成・更新の来歴", () => {
  const ch = (key: string, op: RowChange["op"], at: string, actor: string): RowChange =>
    ({ key, op, at, actor, before: null, after: null, batch: "b", id: at } as unknown as RowChange);
  // listChanges は新しい順
  const newestFirst = (xs: RowChange[]) => [...xs].sort((a, b) => (a.at < b.at ? 1 : -1));

  it("履歴が無ければ空（作成者を作らない）", () => {
    expect(deriveMeta([], "k")).toBeNull();
  });

  it("画面から作って直した行は、作った人と直した人", () => {
    const m = deriveMeta(newestFirst([ch("k", "insert", "2026-01-01", "山田"), ch("k", "update", "2026-01-03", "佐藤")]), "k");
    expect(m).toEqual({ createdBy: "山田", createdAt: "2026-01-01", updatedBy: "佐藤", updatedAt: "2026-01-03" });
  });

  it("取込で入った行は、取り込み操作をした人と時刻", () => {
    const m = deriveMeta([ch(IMPORT_KEY, "insert", "2026-01-02", "取込担当")], "k");
    expect(m).toEqual({ createdBy: "取込担当", createdAt: "2026-01-02", updatedBy: "取込担当", updatedAt: "2026-01-02" });
  });

  it("全置換より前の、その行の履歴は、いまの行のものではない", () => {
    const m = deriveMeta(
      newestFirst([ch("k", "insert", "2026-01-01", "山田"), ch(IMPORT_KEY, "insert", "2026-02-01", "取込担当")]),
      "k",
    );
    expect(m?.createdBy).toBe("取込担当");
  });

  it("全置換のあとに直した行は、作成は取込・更新は直した人", () => {
    const m = deriveMeta(
      newestFirst([ch(IMPORT_KEY, "insert", "2026-02-01", "取込担当"), ch("k", "update", "2026-02-05", "佐藤")]),
      "k",
    );
    expect(m).toMatchObject({ createdBy: "取込担当", updatedBy: "佐藤", updatedAt: "2026-02-05" });
  });
});
