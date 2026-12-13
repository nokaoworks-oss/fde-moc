import { describe, expect, it } from "vitest";
import { FIELD_KINDS } from "@/lib/ontology/schema";
import {
  FIELD_INFO,
  attributeFits,
  attributeValueError,
  bindsAttribute,
  columnForNewField,
  evalCalc,
  fieldTileProblem,
  fieldInfo,
  fieldValueError,
  joinMulti,
  normalizeEntryValues,
  optionWithSeparator,
  parseFiles,
  splitMulti,
  stringifyFiles,
} from "./fields";

describe("項目の種類の一覧", () => {
  it("スキーマの種類と過不足なく対応する（足したのにパレットに出ない・逆を防ぐ）", () => {
    expect(FIELD_INFO.map((i) => i.kind).sort()).toEqual([...FIELD_KINDS].sort());
  });

  it("値を書く項目は、保存する型を持つ", () => {
    for (const i of FIELD_INFO) {
      if (i.binds) expect(i.storage, i.kind).toBeDefined();
      else expect(i.storage, i.kind).toBeUndefined();
    }
  });

  it("部品と記録は値を持たない", () => {
    for (const k of ["label", "space", "rule", "group", "recordNo", "creator", "updatedAt", "calc"] as const)
      expect(bindsAttribute(k), k).toBe(false);
  });

  it("未知の種類は止める", () => {
    expect(() => fieldInfo("nope" as never)).toThrow();
  });
});

describe("結びつけられる属性", () => {
  it("型の合う属性だけ", () => {
    expect(attributeFits("number", { type: "number" })).toBe(true);
    expect(attributeFits("number", { type: "string" })).toBe(false);
    expect(attributeFits("date", { type: "date" })).toBe(true);
    expect(attributeFits("date", { type: "string" })).toBe(false);
    expect(attributeFits("text", { type: "string" })).toBe(true);
    expect(attributeFits("text", { type: "number" })).toBe(false);
  });

  it("単一の選択は選択肢型か文字列、複数の選択は文字列だけ", () => {
    expect(attributeFits("dropdown", { type: "enum" })).toBe(true);
    expect(attributeFits("radio", { type: "string" })).toBe(true);
    expect(attributeFits("checkbox", { type: "string" })).toBe(true);
    expect(attributeFits("checkbox", { type: "enum" })).toBe(false);
  });

  it("値を持たない種類にはどの属性も結びつけられない", () => {
    expect(attributeFits("label", { type: "string" })).toBe(false);
    expect(attributeFits("calc", { type: "number" })).toBe(false);
  });
});

describe("値の検証", () => {
  it("空は検証しない（必須は別に見る）", () => {
    expect(attributeValueError("number", undefined, "")).toBeUndefined();
  });

  it("数値・日付・選択肢・はい/いいえを、属性の型で見る", () => {
    expect(attributeValueError("number", undefined, "1,234.5")).toBeUndefined();
    expect(attributeValueError("number", undefined, "abc")).toBeDefined();
    expect(attributeValueError("number", undefined, " ")).toBeDefined(); // 空白だけは「空」ではなく誤り
    expect(attributeValueError("date", undefined, "2026-02-28")).toBeUndefined();
    expect(attributeValueError("date", undefined, "2026-02-30")).toBeDefined(); // 存在しない日
    expect(attributeValueError("date", undefined, "2026/02/01")).toBeDefined();
    expect(attributeValueError("enum", ["a", "b"], "a")).toBeUndefined();
    expect(attributeValueError("enum", ["a", "b"], "c")).toBeDefined();
    expect(attributeValueError("boolean", undefined, "true")).toBeUndefined();
    expect(attributeValueError("boolean", undefined, "yes")).toBeDefined();
    expect(attributeValueError("string", undefined, "何でも")).toBeUndefined();
  });

  it("時刻・日時・リンクは種類ごとの書式を見る", () => {
    expect(fieldValueError("time", "09:30")).toBeUndefined();
    expect(fieldValueError("time", "24:00")).toBeDefined();
    expect(fieldValueError("time", "9:30")).toBeDefined();
    expect(fieldValueError("datetime", "2026-01-31T09:30")).toBeUndefined();
    expect(fieldValueError("datetime", "2026-01-31 09:30")).toBeDefined();
    expect(fieldValueError("link", "https://example.com/a")).toBeUndefined();
    expect(fieldValueError("link", "/ontology/x")).toBeUndefined();
    expect(fieldValueError("link", "javascript:alert(1)")).toBeDefined(); // 実行できるリンクは通さない
    expect(fieldValueError("link", "example.com")).toBeDefined();
    expect(fieldValueError("text", "なんでも")).toBeUndefined();
  });
});

describe("複数の値", () => {
  it("区切りで往復する", () => {
    expect(splitMulti(joinMulti(["a", "b"]))).toEqual(["a", "b"]);
    expect(splitMulti("")).toEqual([]);
  });
  it("選択肢に区切りを含めさせない", () => {
    expect(optionWithSeparator(["a", "b;c"])).toBe("b;c");
    expect(optionWithSeparator(["a", "b"])).toBeUndefined();
  });
});

describe("計算", () => {
  const attrs = { qty: "3", price: "1,200", zero: 0, blank: "", text: "abc" };
  it("四則と整数除算", () => {
    expect(evalCalc({ left: "qty", op: "*", right: "price" }, attrs)).toBe(3600);
    expect(evalCalc({ left: "price", op: "-", right: "100" }, attrs)).toBe(1100);
    expect(evalCalc({ left: "price", op: "/", right: "qty" }, attrs)).toBe(400);
    expect(evalCalc({ left: "7", op: "//", right: "2" }, attrs)).toBe(3);
    expect(evalCalc({ left: "qty", op: "+", right: "0.5" }, attrs)).toBe(3.5);
  });
  it("計算できないときは空（0 にして誤りを隠さない）", () => {
    expect(evalCalc({ left: "qty", op: "/", right: "zero" }, attrs)).toBeUndefined(); // 0 割り
    expect(evalCalc({ left: "qty", op: "+", right: "blank" }, attrs)).toBeUndefined(); // 空
    expect(evalCalc({ left: "qty", op: "+", right: "text" }, attrs)).toBeUndefined(); // 数でない
    expect(evalCalc({ left: "qty", op: "+", right: "nothing" }, attrs)).toBeUndefined(); // 無い属性
  });
});

describe("添付ファイルの値", () => {
  it("JSON の配列で往復し、壊れていたら空", () => {
    const f = [{ id: "a1", name: "見積書.pdf", size: 10 }];
    expect(parseFiles(stringifyFiles(f))).toEqual(f);
    expect(stringifyFiles([])).toBe("");
    expect(parseFiles("")).toEqual([]);
    expect(parseFiles("{oops")).toEqual([]);
    expect(parseFiles('[{"id":1}]')).toEqual([]);
    expect(parseFiles(undefined)).toEqual([]);
  });
});

describe("保存する値の整え", () => {
  const columns = [
    { name: "氏名", type: "string" as const },
    { name: "年齢", type: "number" as const },
    { name: "生年月日", type: "date" as const },
    { name: "区分", type: "string" as const },
  ];
  const f = (column: string, kind: Parameters<typeof fieldInfo>[0], extra: { required?: boolean; options?: string[] } = {}) => ({
    column, kind, options: extra.options ?? [], required: extra.required ?? false,
  });
  const fields = [
    f("氏名", "text", { required: true }),
    f("年齢", "number"),
    f("生年月日", "date"),
    f("区分", "dropdown", { options: ["A", "B"] }),
  ];

  it("型に合わせて整え、空は消す列にする", () => {
    const r = normalizeEntryValues(columns, fields, { 氏名: "山田", 年齢: "1,234", 生年月日: "", 区分: "A" }, false);
    expect(r.errors).toEqual({});
    expect(r.set).toEqual({ 氏名: "山田", 年齢: "1234", 区分: "A" });
    expect(r.clear).toEqual(["生年月日"]);
  });

  it("入力先に無い列・アプリの入力欄に置かれていない列は、黙って捨てず誤りにする", () => {
    const r = normalizeEntryValues(columns, fields.slice(0, 2), { 氏名: "a", zzz: "x", 区分: "A" }, false);
    expect(r.errors.zzz).toMatch(/入力先にありません/);
    expect(r.errors.区分).toMatch(/入力欄にありません/);
  });

  it("型違い・選択肢外・実在しない日付は止める", () => {
    const r = normalizeEntryValues(columns, fields, { 氏名: "a", 年齢: "abc", 区分: "C", 生年月日: "2026-02-30" }, false);
    expect(Object.keys(r.errors).sort()).toEqual(["区分", "年齢", "生年月日"].sort());
  });

  it("必須は、空でも未送信でも新規では止める。更新では送られた空だけ止める", () => {
    expect(normalizeEntryValues(columns, fields, { 氏名: " " }, false).errors.氏名).toBeDefined();
    expect(normalizeEntryValues(columns, fields, {}, false).errors.氏名).toBeDefined();
    expect(normalizeEntryValues(columns, fields, {}, true).errors).toEqual({});
    expect(normalizeEntryValues(columns, fields, { 氏名: "" }, true).errors.氏名).toBeDefined();
  });

  it("複数選択は 1 つずつ選択肢に照らす", () => {
    const multi = [f("区分", "multiselect", { options: ["A", "B"] })];
    expect(normalizeEntryValues(columns, multi, { 区分: "A;B" }, true).errors).toEqual({});
    expect(normalizeEntryValues(columns, multi, { 区分: "A;C" }, true).errors.区分).toBeDefined();
  });
});

describe("入力項目ウィジェットの検証", () => {
  const columns = [
    { name: "氏名", type: "string" as const },
    { name: "数量", type: "number" as const },
    { name: "受付番号", type: "string" as const },
  ];
  const base = { options: [] as string[], required: false, create: false };
  const key = { column: "受付番号", mode: "auto" as const };

  it("正しい設定は通す", () => {
    expect(fieldTileProblem("氏名", { ...base, kind: "text", column: "氏名" }, columns, key)).toBeUndefined();
    expect(fieldTileProblem("新規", { ...base, kind: "text", create: true }, columns, key)).toBeUndefined();
    expect(fieldTileProblem("見出し", { ...base, kind: "label" }, columns, key)).toBeUndefined();
    expect(fieldTileProblem("番号", { ...base, kind: "recordNo" }, columns, key)).toBeUndefined();
    expect(fieldTileProblem("倍", { ...base, kind: "calc", calc: { left: "数量", op: "*", right: "2" } }, columns, key)).toBeUndefined();
  });

  it("結びつけが無い・型違い・実在しない列・同名の新規は止める", () => {
    expect(fieldTileProblem("a", { ...base, kind: "text" }, columns, key)).toMatch(/結びつける/);
    expect(fieldTileProblem("a", { ...base, kind: "number", column: "氏名" }, columns, key)).toMatch(/結びつけられません/);
    expect(fieldTileProblem("a", { ...base, kind: "text", column: "nope" }, columns, key)).toMatch(/入力先に無い/);
    expect(fieldTileProblem("a", { ...base, kind: "text", column: "氏名", create: true }, columns, key)).toBeDefined();
    expect(fieldTileProblem("氏名", { ...base, kind: "text", create: true }, columns, key)).toMatch(/既にあります/);
  });

  it("自動採番の主キーには入力欄を結びつけられない（業務キーなら結びつけられる）", () => {
    expect(fieldTileProblem("a", { ...base, kind: "text", column: "受付番号" }, columns, key)).toMatch(/自動採番/);
    expect(fieldTileProblem("a", { ...base, kind: "text", column: "受付番号" }, columns, { ...key, mode: "column" })).toBeUndefined();
  });

  it("値を持たない種類には列も計算式も付けない", () => {
    expect(fieldTileProblem("a", { ...base, kind: "label", column: "氏名" }, columns, key)).toBeDefined();
    expect(fieldTileProblem("a", { ...base, kind: "creator", create: true }, columns, key)).toBeDefined();
    expect(fieldTileProblem("a", { ...base, kind: "recordNo", column: "氏名" }, columns, key)).toBeDefined();
    expect(fieldTileProblem("a", { ...base, kind: "text", column: "氏名", calc: { left: "数量", op: "+", right: "1" } }, columns, key)).toBeDefined();
  });

  it("選択肢は、必要・重複なし・空なし・区切りを含まない", () => {
    expect(fieldTileProblem("a", { ...base, kind: "radio", create: true }, columns, key)).toMatch(/選択肢が必要/);
    expect(fieldTileProblem("a", { ...base, kind: "radio", create: true, options: ["x", "x"] }, columns, key)).toMatch(/重複/);
    expect(fieldTileProblem("a", { ...base, kind: "radio", create: true, options: ["x", " "] }, columns, key)).toMatch(/空の選択肢/);
    expect(fieldTileProblem("a", { ...base, kind: "checkbox", create: true, options: ["x;y"] }, columns, key)).toMatch(/使えません/);
  });

  it("計算式は実在する数値の列か数値だけ", () => {
    expect(fieldTileProblem("a", { ...base, kind: "calc" }, columns, key)).toMatch(/計算式が必要/);
    expect(fieldTileProblem("a", { ...base, kind: "calc", calc: { left: "氏名", op: "+", right: "1" } }, columns, key)).toMatch(/数値ではありません/);
    expect(fieldTileProblem("a", { ...base, kind: "calc", calc: { left: "zzz", op: "+", right: "1" } }, columns, key)).toMatch(/入力先に無い/);
  });

  it("新しい項目の列は、タイトルそのままの名前で、型は種類で決まる", () => {
    expect(columnForNewField(" 区分 ", { kind: "dropdown" })).toEqual({ name: "区分", type: "string" });
    expect(columnForNewField("数", { kind: "number" }).type).toBe("number");
    expect(() => columnForNewField("x", { kind: "label" })).toThrow();
  });
});
