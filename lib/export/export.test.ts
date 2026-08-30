import { describe, it, expect } from "vitest";
import { docToCsv, tableToCsv } from "./csv";
import { docToMarkdown } from "./markdown";
import type { ExportDoc, ExportTable } from "./types";

/**
 * 書き出し。税理士へ渡す・他システムへ移す経路なので、
 * 壊れると年末の切り替えが止まる。壊れやすい所を固定しておく。
 */

const table: ExportTable = {
  name: "科目別残高",
  columns: [
    { name: "code", label: "科目コード" },
    { name: "name", label: "勘定科目" },
    { name: "bal", label: "残高", type: "number" },
  ],
  rows: [
    { code: "110", name: "普通預金", bal: 1443500 },
    { code: "120", name: "売掛金, 未収", bal: 3700000 },
  ],
  total: { column: "bal", value: 5143500 },
};

const doc: ExportDoc = { title: "貸借対照表", subtitle: "会計年度: 2026", tables: [table] };

describe("CSV", () => {
  it("Excel が文字化けしないよう BOM を必ず付ける", () => {
    expect(docToCsv(doc).charCodeAt(0)).toBe(0xfeff);
  });

  it("カンマを含む値は引用する（列がずれるのを防ぐ）", () => {
    expect(tableToCsv(table)).toContain('"売掛金, 未収"');
  });

  it("引用符は二重にして逃がす", () => {
    const t = { ...table, rows: [{ code: 'a"b', name: "", bal: 0 }] };
    expect(tableToCsv(t)).toContain('"a""b"');
  });

  it("見出しは列名でなく表示名で出す（受け取る人が読める）", () => {
    expect(tableToCsv(table).split("\r\n")[0]).toBe("科目コード,勘定科目,残高");
  });

  it("表が複数あるときは表名で区切って続ける", () => {
    const two = { ...doc, tables: [table, { ...table, name: "月次推移" }] };
    const csv = docToCsv(two);
    expect(csv).toContain("科目別残高");
    expect(csv).toContain("月次推移");
  });
});

describe("Markdown", () => {
  it("数値列は右寄せにする", () => {
    expect(docToMarkdown(doc)).toContain("| :--- | :--- | ---: |");
  });

  it("金額は桁区切りで出す", () => {
    expect(docToMarkdown(doc)).toContain("1,443,500");
  });

  it("合計があれば合計行を足す", () => {
    expect(docToMarkdown(doc)).toContain("**5,143,500**");
  });

  it("セル内の | は表を壊すので逃がす", () => {
    const t = { ...table, rows: [{ code: "a|b", name: "", bal: 0 }] };
    expect(docToMarkdown({ ...doc, tables: [t] })).toContain("a\|b");
  });
});
