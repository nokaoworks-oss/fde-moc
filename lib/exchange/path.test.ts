import { describe, it, expect } from "vitest";
import path from "path";
import { resolveExchangePath, isPickupTarget, processedName } from "./path";

const ROOT = path.resolve("/data/exchange");

describe("連携フォルダの解決", () => {
  it("根の下なら通す", () => {
    expect(resolveExchangePath(ROOT, "kintone/in")).toBe(path.join(ROOT, "kintone", "in"));
  });

  it("根そのものも通す", () => {
    expect(resolveExchangePath(ROOT, ".")).toBe(ROOT);
  });

  it("外へ出ようとしたら止める", () => {
    expect(() => resolveExchangePath(ROOT, "../../etc")).toThrow(/外/);
  });

  it("途中で戻って外へ出るのも止める", () => {
    expect(() => resolveExchangePath(ROOT, "a/b/../../../x")).toThrow(/外/);
  });

  it("絶対パスは使えない", () => {
    expect(() => resolveExchangePath(ROOT, "/etc/passwd")).toThrow(/絶対パス/);
  });

  it("Windows のドライブ指定も使えない", () => {
    expect(() => resolveExchangePath(ROOT, "C:\Windows")).toThrow(/絶対パス/);
  });

  it("UNC も使えない", () => {
    expect(() => resolveExchangePath(ROOT, "\\server\share")).toThrow(/絶対パス/);
  });

  it("空は拒む", () => {
    expect(() => resolveExchangePath(ROOT, "")).toThrow();
  });

  it("根に似た別フォルダへは出られない（前方一致だけで通さない）", () => {
    expect(() => resolveExchangePath(ROOT, "../exchange-other")).toThrow(/外/);
  });

  it("日本語のフォルダ名は通す（文字種は縛らない）", () => {
    expect(resolveExchangePath(ROOT, "会計/受信")).toBe(path.join(ROOT, "会計", "受信"));
  });
});

describe("取り込む対象", () => {
  it("表形式だけ受け取る", () => {
    expect(isPickupTarget("a.csv")).toBe(true);
    expect(isPickupTarget("a.TSV")).toBe(true);
    expect(isPickupTarget("a.xlsx")).toBe(true);
  });

  it("JSON は受け取らない（入れ子を推し量ることになるため）", () => {
    expect(isPickupTarget("a.json")).toBe(false);
  });

  it("隠しファイルは拾わない", () => {
    expect(isPickupTarget(".DS_Store")).toBe(false);
    expect(isPickupTarget(".a.csv")).toBe(false);
  });

  it("拡張子なしは拾わない", () => {
    expect(isPickupTarget("README")).toBe(false);
  });
});

describe("取り込み済みの退避名", () => {
  it("同じ名前が繰り返し届いても上書きしない", () => {
    const a = processedName("export.csv", new Date("2026-12-10T01:02:03Z"));
    const b = processedName("export.csv", new Date("2026-12-11T01:02:03Z"));
    expect(a).not.toBe(b);
    expect(a).toMatch(/^export-\d{8}-\d{6}\.csv$/);
  });

  it("拡張子を保つ", () => {
    expect(processedName("a.b.xlsx", new Date("2026-12-10T00:00:00Z"))).toMatch(/\.xlsx$/);
  });
});
