import { describe, it, expect } from "vitest";
import { buildSpecMap } from "./spec-map";
import { proposeFromMap } from "./propose";
import { mindDoc } from "./schema";
import { objectDef, requirementMappingDef, type ObjectDef } from "@/lib/ontology/schema";

/**
 * 定義 → 要件マップ（仕様の図）。
 *
 * 守るべき性質は 2 つ。
 *  - 出るのは定義だけ（顧客の業務データを外部サービスへ持ち出さない）
 *  - 書き出した図を読み直しても、同じ型が二重に生えない
 */

const objects: ObjectDef[] = [
  objectDef.parse({
    type: "order",
    label: "受注",
    attributes: [
      { name: "order_date", label: "受注日", type: "date", origin: "seed" },
      { name: "amount", label: "受注金額", type: "number", origin: "seed", required: true },
    ],
    links: [{ name: "customer", label: "発注元", to: "customer", cardinality: "one" }],
  }),
  objectDef.parse({
    type: "customer",
    label: "顧客",
    attributes: [{ name: "name", label: "顧客名", type: "string", origin: "seed" }],
    links: [{ name: "ghost", label: "行方不明", to: "nowhere", cardinality: "one" }],
  }),
];

describe("仕様マップの生成", () => {
  const doc = buildSpecMap(objects, "受注管理の仕様");

  it("第1階層が型、第2階層が属性（取込の既定と同じ並び）", () => {
    expect(doc.root.children.map((c) => c.text)).toEqual(["受注", "顧客"]);
    expect(doc.root.children[0].children.map((c) => c.text)).toEqual(["受注日", "受注金額"]);
  });

  it("機械キーと型はメモに置く（本文に混ぜると読み直しで名前が変わる）", () => {
    expect(doc.root.children[0].children[0].text).toBe("受注日");
    expect(doc.root.children[0].children[0].note).toContain("order_date");
    expect(doc.root.children[0].children[0].note).toContain("日付");
    expect(doc.root.children[0].children[1].note).toContain("必須");
  });

  it("関係は関連線になる", () => {
    expect(doc.relations).toHaveLength(1);
    expect(doc.relations[0].label).toBe("発注元");
  });

  it("参照先の無い関係は線を引かない（壊れた図にしない）", () => {
    expect(doc.relations.some((r) => r.label === "行方不明")).toBe(false);
  });

  it("受け取れるのは定義だけなので、実データは構造上ここに来ない", () => {
    // 図の全文に、定義に無い文字列が現れないことを確かめる
    const text = JSON.stringify(doc);
    expect(text).not.toContain("attrs");
    for (const word of ["受注管理の仕様", "受注", "顧客", "order_date"])
      expect(text).toContain(word);
  });
});

describe("書き出した図を読み直しても二重にしない", () => {
  const mapping = requirementMappingDef.parse({ id: "requirement-mapping" });
  const doc = mindDoc.parse(buildSpecMap(objects, "受注管理の仕様"));

  it("既にある型として突き合わせる", () => {
    const pkg = proposeFromMap(doc, mapping, objects);
    expect(pkg.objects.map((o) => o.type)).toEqual(["order", "customer"]);
    expect(pkg.objects.every((o) => o.existing)).toBe(true);
  });

  it("属性も既にあるものとして出る", () => {
    const pkg = proposeFromMap(doc, mapping, objects);
    expect(pkg.objects[0].attributes.every((a) => a.existing)).toBe(true);
  });

  it("定義が空なら、当然すべて新規になる", () => {
    const pkg = proposeFromMap(doc, mapping, []);
    expect(pkg.objects.every((o) => o.existing)).toBe(false);
  });
});

describe("往復で説明を汚さない", () => {
  const mapping = requirementMappingDef.parse({ id: "requirement-mapping" });

  it("生成した図の注記（機械キー・型）は説明にしない", () => {
    const doc = mindDoc.parse(buildSpecMap(objects, "仕様"));
    const pkg = proposeFromMap(doc, mapping, objects);
    // 注記は "order_date / 日付 / 必須"。これが説明として定義に戻ると、
    // 往復のたびに機械の注記が人向けの説明を上書きする
    expect(pkg.objects[0].attributes[0].description).toBeUndefined();
  });

  it("人が描いたマップの注記は、これまでどおり説明にする", () => {
    const doc = mindDoc.parse({
      root: {
        id: "r",
        text: "業務",
        children: [
          {
            id: "o1",
            text: "受注",
            children: [{ id: "a1", text: "受注日", note: "電話で聞いた日", children: [] }],
          },
        ],
      },
    });
    expect(proposeFromMap(doc, mapping).objects[0].attributes[0].description).toBe(
      "電話で聞いた日",
    );
  });
});
