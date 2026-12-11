import { describe, it, expect } from "vitest";
import { viewSql } from "./sql";
import { viewDef, type ViewDef } from "@/lib/ontology/schema";

const t = (id: string) => `t_${id}`;
const base = (over: Partial<ViewDef> = {}): ViewDef => ({
  id: "v1",
  label: "ビュー",
  sources: ["a", "b"],
  primaryKey: [],
  resolveBy: [],
  ...over,
});

describe("viewSql", () => {
  it("元データセットを名前で和集合にする（列順が違ってよい）", () => {
    const sql = viewSql(base(), t);
    expect(sql).toContain('select * from "t_a"');
    expect(sql).toContain("union all by name");
    expect(sql).toContain('select * from "t_b"');
    expect(sql).not.toContain("row_number");
  });

  it("元データセットが無ければ作らない", () => {
    expect(() => viewSql(base({ sources: [] }), t)).toThrow();
  });

  it("主キーを決めると重複排除する", () => {
    const sql = viewSql(base({ primaryKey: ["id"], resolveBy: ["updated_at"] }), t);
    expect(sql).toContain('partition by "id"');
    expect(sql).toContain('order by "updated_at" desc');
    expect(sql).toContain("__rn = 1");
  });

  it("複数列の主キーと複数の根拠を順に使う", () => {
    const sql = viewSql(base({ primaryKey: ["tenant", "id"], resolveBy: ["ver", "ts"] }), t);
    expect(sql).toContain('partition by "tenant", "id"');
    expect(sql).toContain('order by "ver" desc, "ts" desc');
  });

  it("根拠が無いときは主キーで並べる（スキーマが弾くので通常は届かない）", () => {
    const sql = viewSql(base({ primaryKey: ["id"] }), t);
    expect(sql).toContain('order by "id" desc');
  });

  it("スキーマが、根拠なしの重複排除と主キーなしの削除列を弾く", () => {
    expect(viewDef.safeParse({ id: "v", label: "x", sources: ["a"], primaryKey: ["id"] }).success).toBe(false);
    expect(viewDef.safeParse({ id: "v", label: "x", sources: ["a"], deleteColumn: "d" }).success).toBe(false);
    expect(
      viewDef.safeParse({ id: "v", label: "x", sources: ["a"], primaryKey: ["id"], resolveBy: ["ts"], deleteColumn: "d" }).success,
    ).toBe(true);
  });

  it("削除列は重複排除の『後』に効く", () => {
    const sql = viewSql(base({ primaryKey: ["id"], resolveBy: ["ts"], deleteColumn: "deleted" }), t);
    const rn = sql.indexOf("__rn = 1");
    const del = sql.indexOf('coalesce(try_cast("deleted"');
    expect(rn).toBeGreaterThan(-1);
    // 削除の絞り込みが重複排除より外側（後ろ）にある
    expect(del).toBeGreaterThan(rn);
  });

  it("削除列は try_cast で読む（宣言型と物理型がずれていても読める／読めない値は残す）", () => {
    const sql = viewSql(base({ primaryKey: ["id"], resolveBy: ["ts"], deleteColumn: "deleted" }), t);
    expect(sql).toContain('coalesce(try_cast("deleted" as boolean), false)');
  });

  it("識別子の二重引用符をエスケープする", () => {
    const sql = viewSql(base({ sources: ["a"], primaryKey: ['we"ird'] }), t);
    expect(sql).toContain('"we""ird"');
  });
});
