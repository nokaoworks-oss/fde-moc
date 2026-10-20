import { describe, it, expect } from "vitest";
import { proposeFromMap, machineKey, guessType } from "./propose";
import { mindDoc } from "./schema";
import { requirementMappingDef, type ObjectDef } from "@/lib/ontology/schema";

/**
 * 要件マップの読み替え。
 *
 * ここが緩むと 2 つのことが起きる。
 *  - 同じマップを読み直すたびに同じ型が二重に生える（取込の「後勝ち」と同じ穴）
 *  - 拾えなかったノードが黙って消え、「言ったのに入っていない」に誰も気づけない
 * どちらも後から直せないので、性質として書き下しておく。
 */

const mapping = requirementMappingDef.parse({
  id: "requirement-mapping",
  typeHints: [
    { type: "date", contains: ["日付"] },
    { type: "number", contains: ["金額", "数量"] },
  ],
});

const n = (id: string, text: string, children: unknown[] = [], extra: object = {}) => ({
  id,
  text,
  children,
  ...extra,
});

const doc = mindDoc.parse({
  root: n("r", "受注管理", [
    n("o1", "受注", [
      n("a1", "受注日付", [n("d1", "顧客から注文をもらった日")]),
      n("a2", "受注金額"),
      n("a3", "担当者"),
    ]),
    n("o2", "顧客", [n("a4", "顧客名")]),
  ]),
  relations: [{ id: "rel1", from: "o1", to: "o2", label: "発注元" }],
});

describe("階層の読み替え", () => {
  const pkg = proposeFromMap(doc, mapping);

  it("第1階層が型、第2階層が属性になる", () => {
    expect(pkg.objects.map((o) => o.label)).toEqual(["受注", "顧客"]);
    expect(pkg.objects[0].attributes.map((a) => a.label)).toEqual([
      "受注日付",
      "受注金額",
      "担当者",
    ]);
  });

  it("属性より深いノードは説明として吸収する（捨てない）", () => {
    expect(pkg.objects[0].attributes[0].description).toBe("顧客から注文をもらった日");
  });

  it("中心トピックは型にしない（マップの題名なので）", () => {
    expect(pkg.objects.some((o) => o.label === "受注管理")).toBe(false);
  });

  it("階層の割り当ては定義で変えられる（コードの分岐にしない）", () => {
    const deeper = requirementMappingDef.parse({
      id: "requirement-mapping",
      objectDepth: 2,
      attributeDepth: 3,
    });
    const pkg2 = proposeFromMap(doc, deeper);
    expect(pkg2.objects.map((o) => o.label)).toEqual(["受注日付", "受注金額", "担当者", "顧客名"]);
  });
});

describe("型の推定", () => {
  it("推定語に当たれば下書きの型を変える", () => {
    expect(guessType("受注日付", mapping)).toBe("date");
    expect(guessType("受注金額", mapping)).toBe("number");
  });

  it("当たらなければ既定のまま（勝手に決めない）", () => {
    expect(guessType("担当者", mapping)).toBe("string");
  });

  it("推定語はコードではなく定義にある（語彙を変えれば追随する）", () => {
    const en = requirementMappingDef.parse({
      id: "requirement-mapping",
      typeHints: [{ type: "number", contains: ["amount"] }],
    });
    expect(guessType("Order Amount", en)).toBe("number");
    expect(guessType("受注金額", en)).toBe("string");
  });
});

describe("関連線", () => {
  it("両端が型なら、リンクの下書きになる", () => {
    const pkg = proposeFromMap(doc, mapping);
    expect(pkg.objects[0].links).toHaveLength(1);
    expect(pkg.objects[0].links[0].to).toBe(pkg.objects[1].type);
  });

  it("片端が属性なら採らず、読まなかったものとして残す", () => {
    const d = mindDoc.parse({
      ...doc,
      relations: [{ id: "rel2", from: "o1", to: "a4", label: "?" }],
    });
    const pkg = proposeFromMap(d, mapping);
    expect(pkg.objects[0].links).toHaveLength(0);
    expect(pkg.skipped.some((s) => s.nodeId === "rel2")).toBe(true);
  });
});

describe("未チェック＝まだ聞けていないこと", () => {
  it("未チェックのノードだけを課題として拾う", () => {
    const d = mindDoc.parse({
      root: n("r", "受注管理", [
        n("o1", "受注", [
          n("a1", "支払条件", [], { checkbox: false }),
          n("a2", "受注金額", [], { checkbox: true }),
          n("a3", "担当者"),
        ]),
      ]),
    });
    const pkg = proposeFromMap(d, mapping);
    expect(pkg.issues.map((i) => i.title)).toEqual(["支払条件"]);
  });

  it("どの話の中で出たのかを残す（残さないと確認しに行けない）", () => {
    const d = mindDoc.parse({
      root: n("r", "受注管理", [n("o1", "受注", [n("a1", "支払条件", [], { checkbox: false })])]),
    });
    expect(proposeFromMap(d, mapping).issues[0].path).toEqual(["受注管理", "受注"]);
  });

  it("課題にするかどうかも定義で切れる", () => {
    const off = requirementMappingDef.parse({
      id: "requirement-mapping",
      issueFromUnchecked: false,
    });
    const d = mindDoc.parse({
      root: n("r", "受注管理", [n("o1", "受注", [n("a1", "支払条件", [], { checkbox: false })])]),
    });
    expect(proposeFromMap(d, off).issues).toHaveLength(0);
  });
});

describe("読み直しても二重にしない", () => {
  const first = proposeFromMap(doc, mapping);
  const applied: ObjectDef[] = first.objects.map((o) => ({
    type: o.type,
    label: o.label,
    attributes: o.attributes.map((a) => ({
      name: a.name,
      label: a.label,
      type: a.type,
      origin: "requirement" as const,
      source: { system: "depsmind", documentId: "m1", nodeId: a.nodeId },
    })),
    links: [],
    source: { system: "depsmind", documentId: "m1", nodeId: o.nodeId },
  }));

  it("同じノードから来た型は「更新」として出る", () => {
    const again = proposeFromMap(doc, mapping, applied);
    expect(again.objects.every((o) => o.existing)).toBe(true);
    expect(again.objects.map((o) => o.type)).toEqual(applied.map((o) => o.type));
  });

  it("既にある属性は、定義に入っている機械キーをそのまま見せる", () => {
    // 作り直すと、画面が「既存」と言いながら実在しないキーを出す
    // （実際は received_on なのに attr_na1 と並ぶ）。型は使い回しているので属性も揃える。
    const again = proposeFromMap(doc, mapping, applied);
    const shown = again.objects[0].attributes.map((a) => a.name);
    expect(shown).toEqual(applied[0].attributes.map((a) => a.name));
  });

  it("表示名を書き換えても、同じ型として突き合わせる（名前を鍵にしない）", () => {
    const renamed = mindDoc.parse({
      ...doc,
      root: { ...doc.root, children: [{ ...doc.root.children[0], text: "受注ヘッダ" }] },
    });
    const again = proposeFromMap(renamed, mapping, applied);
    expect(again.objects[0].existing).toBe(true);
    expect(again.objects[0].type).toBe(applied[0].type);
    expect(again.objects[0].label).toBe("受注ヘッダ");
  });

  it("既にある型名を新規が横取りしない", () => {
    const other: ObjectDef[] = [
      { type: "order", label: "既存", attributes: [], links: [] },
    ];
    const d = mindDoc.parse({ root: n("r", "x", [n("o9", "order")]) });
    expect(proposeFromMap(d, mapping, other).objects[0].type).not.toBe("order");
  });
});

describe("読まなかったものを必ず見せる", () => {
  it("割り当てのない階層は理由付きで残す", () => {
    const shallow = requirementMappingDef.parse({
      id: "requirement-mapping",
      objectDepth: 1,
      attributeDepth: 3,
    });
    const pkg = proposeFromMap(doc, shallow);
    expect(pkg.skipped.some((s) => s.text === "受注日付")).toBe(true);
  });

  it("独立した木の中心も黙って捨てない", () => {
    const d = mindDoc.parse({
      root: n("r", "受注管理", []),
      floating: [n("f1", "あとで整理", [n("f2", "在庫")])],
    });
    const pkg = proposeFromMap(d, mapping);
    expect(pkg.skipped.some((s) => s.nodeId === "f1")).toBe(true);
    expect(pkg.objects.map((o) => o.label)).toEqual(["在庫"]);
  });
});

describe("機械キーの下書き", () => {
  it("英数から作れるならそれを使う", () => {
    expect(machineKey("Order Amount", "n1", "attr")).toBe("order_amount");
  });

  it("日本語だけならノード id から決める（安定するので読み直しでも同じ）", () => {
    expect(machineKey("受注金額", "abcd1234", "attr")).toBe("attr_abcd1234");
    expect(machineKey("受注金額", "abcd1234", "attr")).toBe(machineKey("別の名前", "abcd1234", "attr"));
  });

  it("数字始まりは避ける（機械キーとして使えない）", () => {
    expect(machineKey("2024年度", "n9", "obj").startsWith("obj_")).toBe(true);
  });

  it("同じ入れ物の中で衝突したら別名にする", () => {
    const d = mindDoc.parse({
      root: n("r", "x", [n("o1", "受注", [n("a1", "code"), n("a2", "code")])]),
    });
    const attrs = proposeFromMap(d, mapping).objects[0].attributes;
    expect(new Set(attrs.map((a) => a.name)).size).toBe(2);
  });
});

describe("図から消えたものを挙げる（消さない）", () => {
  const first = proposeFromMap(doc, mapping);
  const applied: ObjectDef[] = first.objects.map((o) => ({
    type: o.type,
    label: o.label,
    attributes: o.attributes.map((a) => ({
      name: a.name,
      label: a.label,
      type: a.type,
      origin: "requirement" as const,
      source: { system: "depsmind", documentId: "m1", nodeId: a.nodeId },
    })),
    links: [],
    source: { system: "depsmind", documentId: "m1", nodeId: o.nodeId },
  }));

  it("図から消えた属性を理由付きで挙げる（定義には残す）", () => {
    // 「担当者」を消したマップを読み直す
    const trimmed = mindDoc.parse({
      ...doc,
      root: {
        ...doc.root,
        children: [
          { ...doc.root.children[0], children: doc.root.children[0].children.slice(0, 2) },
          doc.root.children[1],
        ],
      },
    });
    const pkg = proposeFromMap(trimmed, mapping, applied);
    expect(pkg.orphans.map((o) => o.label)).toEqual(["担当者"]);
    // 挙げるだけ。提案には出さない（＝消さない）
    expect(pkg.objects[0].attributes.some((a) => a.label === "担当者")).toBe(false);
  });

  it("図に揃っていれば何も挙げない", () => {
    expect(proposeFromMap(doc, mapping, applied).orphans).toEqual([]);
  });

  it("別のマップで作った型の属性は挙げない（無関係な指摘で埋めない）", () => {
    const other: ObjectDef[] = [
      {
        type: "unrelated",
        label: "手で作った型",
        attributes: [
          { name: "x", label: "X", type: "string" as const, origin: "manual" as const },
        ],
        links: [],
      },
    ];
    expect(proposeFromMap(doc, mapping, [...applied, ...other]).orphans).toEqual([]);
  });
});

describe("複数のヒアリングが同じ概念に触れたとき", () => {
  // 修理部門のヒアリングで「お客様」ができている状態
  const fromRepair: ObjectDef[] = [
    {
      type: "customer",
      label: "お客様",
      attributes: [
        {
          name: "name",
          label: "お名前",
          type: "string" as const,
          origin: "requirement" as const,
          source: {
            system: "depsmind",
            documentId: "m_repair",
            documentLabel: "修理部門のヒアリング",
            nodeId: "n_cust",
          },
        },
      ],
      links: [],
      source: {
        system: "depsmind",
        documentId: "m_repair",
        documentLabel: "修理部門のヒアリング",
        nodeId: "n_cust",
      },
    },
  ];

  // 営業部門のヒアリング。同じ「お客様」が別のノードとして出てくる
  const sales = mindDoc.parse({
    root: n("r2", "営業", [
      n("n_kokyaku", "お客様", [n("n_k1", "与信限度額")]),
      n("n_mitsu", "見積", [n("n_m1", "見積金額")]),
    ]),
  });

  it("同じ表示名の型が既にあることを、出所つきで知らせる", () => {
    // ノード id が違うので機械には同じものか判断できない。材料を出して人に選ばせる
    const pkg = proposeFromMap(sales, mapping, fromRepair);
    const cust = pkg.objects.find((o) => o.label === "お客様");
    expect(cust?.existing).toBe(false);
    expect(cust?.sameLabelAs).toEqual({
      type: "customer",
      label: "お客様",
      from: "修理部門のヒアリング",
    });
  });

  it("同名が無いものには印を付けない", () => {
    const pkg = proposeFromMap(sales, mapping, fromRepair);
    expect(pkg.objects.find((o) => o.label === "見積")?.sameLabelAs).toBeUndefined();
  });

  it("既にある型として当たったものには、同名の印ではなく出所を出す", () => {
    const again = proposeFromMap(
      mindDoc.parse({ root: n("r", "修理", [n("n_cust", "お客様", [n("n_c1", "お名前")])]) }),
      mapping,
      fromRepair,
    );
    expect(again.objects[0].existing).toBe(true);
    expect(again.objects[0].from).toBe("修理部門のヒアリング");
    expect(again.objects[0].sameLabelAs).toBeUndefined();
  });
});

describe("合流を誘導する相手を限る", () => {
  // パイプラインが作った型（出所を持たない）。属性はパイプラインが埋める
  const byPipeline: ObjectDef[] = [
    {
      type: "acct_journal",
      label: "仕訳明細",
      attributes: [
        { name: "debit", label: "借方", type: "number" as const, origin: "pipeline" as const },
      ],
      links: [],
    },
  ];

  it("要件マップから作られていない型には合流を誘導しない", () => {
    // 誘導すると、パイプラインが埋められない属性が永久に空のまま残る
    // （「仕訳明細」という名前のノードから会計の型に属性が入り、値が入らなかった）
    const d = mindDoc.parse({
      root: n("r", "業務", [n("n_z", "仕訳明細", [n("n_z1", "何か")])]),
    });
    expect(proposeFromMap(d, mapping, byPipeline).objects[0].sameLabelAs).toBeUndefined();
  });

  it("要件マップから作られた型には誘導する", () => {
    const fromMap: ObjectDef[] = [
      {
        ...byPipeline[0],
        source: {
          system: "depsmind",
          documentId: "m1",
          documentLabel: "修理部門のヒアリング",
          nodeId: "n_old",
        },
      },
    ];
    const d = mindDoc.parse({
      root: n("r", "業務", [n("n_z", "仕訳明細", [n("n_z1", "何か")])]),
    });
    expect(proposeFromMap(d, mapping, fromMap).objects[0].sameLabelAs?.type).toBe("acct_journal");
  });
});
