import { z } from "zod";

/**
 * キーストーン: オブジェクト・リンク・パイプライン・ダッシュボードを
 * すべて「宣言的定義（JSON）」として表現し、Zod で検証する。
 * UI / ストア / AI / CI はすべてこのスキーマと型を唯一の真実として参照する。
 */

export const attributeType = z.enum([
  "string",
  "number",
  "date",
  "boolean",
  "enum",
]);
export type AttributeType = z.infer<typeof attributeType>;

/** 属性がどこ由来かを示す出所（Lineage と「動的追加」の可視化に使う） */
export const attributeOrigin = z.enum([
  "seed",
  "ai",
  "manual",
  "pipeline",
  "requirement", // 要件マップ（ヒアリング）から取り込んだ
]);
export type AttributeOrigin = z.infer<typeof attributeOrigin>;

/**
 * 定義が「どこから来たか」の錨（server/client 共用）。
 *
 * 外部で描いた要件マップから型・属性を作ると、同じマップを読み直したときに
 * 同じものがもう一度生えて二重になる。ラベル（日本語）は書き換えられるので
 * 突き合わせの鍵にできない ―― 外部側の不変な id を持っておく。
 * これは取込の列突き合わせ（lib/ingest/columns.ts）と同じ考え方で、
 * 「並び順や見た目で当てない」ための最小の記録。
 */
export const defSource = z.object({
  system: z.string().min(1), // 出所システム（例: "depsmind"）
  documentId: z.string().min(1), // 出所の文書 id（例: マップ id）
  nodeId: z.string().min(1), // その中の要素 id
  documentLabel: z.string().optional(), // 人に見せる名前（マップ名など）
  text: z.string().optional(), // 取り込んだ時点の原文（何を読んでこうしたかの証跡）
});
export type DefSource = z.infer<typeof defSource>;

export const attributeDef = z.object({
  name: z.string().min(1), // 機械キー（英数・スネーク）
  label: z.string().min(1), // 表示名（日本語可）
  type: attributeType,
  required: z.boolean().optional(),
  options: z.array(z.string()).optional(), // type=enum のとき
  pii: z.boolean().optional(), // 要配慮個人情報フラグ（D18: 将来の暗号化/アクセス制御の起点）
  origin: attributeOrigin.default("seed"),
  description: z.string().optional(),
  source: defSource.optional(),
});
export type AttributeDef = z.infer<typeof attributeDef>;

export const linkDef = z.object({
  name: z.string().min(1), // 機械キー
  label: z.string().min(1),
  to: z.string().min(1), // 参照先オブジェクト type
  cardinality: z.enum(["one", "many"]).default("one"),
  source: defSource.optional(),
});
export type LinkDef = z.infer<typeof linkDef>;

export const objectDef = z.object({
  type: z.string().min(1), // 機械キー（例: "customer"）
  label: z.string().min(1), // 表示名（例: "顧客"）
  icon: z.string().optional(), // lucide アイコン名
  titleAttribute: z.string().optional(), // 一覧/詳細のタイトルに使う属性
  attributes: z.array(attributeDef),
  links: z.array(linkDef).default([]),
  source: defSource.optional(),
});
export type ObjectDef = z.infer<typeof objectDef>;

/**
 * データセット変換のスペック（宣言的）。パイプライン定義（defs/pipelines）の中身であり、
 * 汎用エンジン（lib/datasets/transform.ts）が DuckDB SQL に変換して実行する。
 * source/left/right/sources はデータセットID。列名・IDは実行時にメタと突き合わせて検証する。
 */
/** 比較演算子。lib/ontology/filter.ts の CompareOp と同じ並びにしてある。 */
export const compareOp = z.enum([
  "eq",
  "ne",
  "contains",
  "gt",
  "lt",
  "gte",
  "lte",
  "empty",
  "notEmpty",
]);
export type CompareOpName = z.infer<typeof compareOp>;

/**
 * 条件のつなぎ方（すべて／いずれか）。既定は all。
 * OR が無いと「A または B」を出すのにアプリやルールを 2 つ作るしかなくなる。
 */
export const matchMode = z.enum(["all", "any"]).default("all");
export type MatchModeName = z.infer<typeof matchMode>;

export const transformSpec = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("select"),
    source: z.string().min(1),
    columns: z
      .array(z.object({ source: z.string().min(1), name: z.string().min(1) }))
      .min(1),
    // 演算子は絞り込み・検証と共通（lib/ontology/filter.ts が唯一の定義）
    where: z
      .array(
        z.object({
          column: z.string().min(1),
          op: compareOp.default("eq"),
          value: z.string().default(""),
          valueColumn: z.string().optional(),
        }),
      )
      .default([]),
    match: matchMode,
  }),
  z.object({
    op: z.literal("join"),
    left: z.string().min(1),
    right: z.string().min(1),
    kind: z.enum(["inner", "left"]).default("inner"),
    on: z
      .array(z.object({ left: z.string().min(1), right: z.string().min(1) }))
      .min(1),
  }),
  z.object({
    op: z.literal("union"),
    sources: z.array(z.string().min(1)).min(2),
  }),
  z.object({
    op: z.literal("aggregate"),
    source: z.string().min(1),
    groupBy: z.array(z.string().min(1)).default([]),
    aggregations: z
      .array(
        z.object({
          fn: z.enum(["count", "sum", "avg", "min", "max"]),
          column: z.string().optional(), // count は省略可（= count(*)）
          name: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    op: z.literal("cast"),
    source: z.string().min(1),
    casts: z
      .array(z.object({ column: z.string().min(1), type: attributeType }))
      .min(1),
  }),
]);
export type TransformSpec = z.infer<typeof transformSpec>;

/**
 * ノードグラフ・パイプライン。加工ノードをつないで出力を作る（Foundry Pipeline Builder 風）。
 * ノードは入力(source)を持たず、接続(edges)が入力の配線を担う。汎用エンジン
 * （lib/datasets/pipeline-graph.ts）が各ノードを SQL サブクエリとして合成する。
 */
export const graphNodeOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("source"), dataset: z.string().min(1) }),
  z.object({
    op: z.literal("select"),
    columns: z
      .array(z.object({ source: z.string().min(1), name: z.string().min(1) }))
      .min(1),
    where: z
      .array(
        z.object({
          column: z.string().min(1),
          op: compareOp.default("eq"),
          value: z.string().default(""),
          valueColumn: z.string().optional(),
        }),
      )
      .default([]),
    match: matchMode,
  }),
  z.object({
    op: z.literal("cast"),
    casts: z
      .array(z.object({ column: z.string().min(1), type: attributeType }))
      .min(1),
  }),
  z.object({
    op: z.literal("aggregate"),
    groupBy: z.array(z.string().min(1)).default([]),
    aggregations: z
      .array(
        z.object({
          fn: z.enum(["count", "sum", "avg", "min", "max"]),
          column: z.string().optional(),
          name: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    op: z.literal("join"),
    kind: z.enum(["inner", "left"]).default("inner"),
    on: z
      .array(z.object({ left: z.string().min(1), right: z.string().min(1) }))
      .min(1),
  }),
  z.object({ op: z.literal("union") }),
]);
export type GraphNodeOp = z.infer<typeof graphNodeOp>;

export const graphNode = z.object({
  id: z.string().min(1),
  op: graphNodeOp,
  x: z.number().default(0),
  y: z.number().default(0),
});
export const graphEdge = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  handle: z.enum(["left", "right"]).optional(), // join の左/右入力の区別
});
export const pipelineGraph = z.object({
  nodes: z.array(graphNode),
  edges: z.array(graphEdge),
  outputNode: z.string().min(1), // 出力データセットになるノード
});
export type PipelineGraph = z.infer<typeof pipelineGraph>;

/**
 * パイプライン定義（Gitの唯一の真実）。データの流れを宣言する。
 * - transform: データセット→データセット（単発の変換。出力先データセットIDを持つ）
 * - graph:     ノードグラフでの多段加工（出力先データセットIDを持つ）
 * - objectify: データセット→オントロジー（列→属性/ID/リンクをマッピングして
 *   オブジェクト型＋インスタンスを生成。パイプライン由来属性は再計算で洗い替え、
 *   アプリ/手入力の属性は保持＝origin分離）
 */
/**
 * 加工ステップ（線形パイプライン用）。起点データセットに絞込/型変換/集計/結合を順に適用する。
 * ノード型グラフの代わりに「1データセット＋ステップ列」で加工を表現する（Contour のボード風）。
 * 汎用エンジン（lib/datasets/transform.ts の composeSteps）が sql-ops を線形合成する。
 */
export const textFn = z.enum(["trim", "upper", "lower", "left", "right", "substring", "replace", "length", "concat"]);
export type TextFn = z.infer<typeof textFn>;

export const mathFn = z.enum(["round", "abs", "ceil", "floor"]);
export type MathFn = z.infer<typeof mathFn>;

export const datePartFn = z.enum(["year", "month", "day", "dayofweek"]);
export type DatePartFn = z.infer<typeof datePartFn>;

/**
 * 計算列の式（宣言）。
 *
 * かつてここは生の SQL 文字列だった。1 行の入力欄に DuckDB の式を書かせる作りで、
 * (1) 書ける人が限られる（ノーコードのはずが SQL の知識が要る）、
 * (2) 保存した定義がそのまま実行される＝**任意の SQL が通る穴**、
 * (3) 打ち間違えても保存でき、ずっとあとの再計算で初めて落ちる、の 3 つを抱えていた。
 *
 * 式を「木」として宣言し、汎用のコンパイラ（lib/datasets/formula.ts）が SQL に翻訳する。
 * 数値の読み替え（VARCHAR 保持の列を数値として扱う）はコンパイラ側の責務にしたので、
 * 定義に cast/coalesce/try_cast が並ばなくなる。
 */
export const formulaFn = z.enum([
  "year", // 日付の年
  "month", // 日付の月
  "day", // 日付の日
  "yearMonth", // 日付 → "YYYY-MM"
  "dateDiffDays", // 2 つの日付の差（日数）
  "round",
  "abs",
  "min", // 小さいほう
  "max", // 大きいほう
  "length", // 文字数
]);
export type FormulaFn = z.infer<typeof formulaFn>;

export const calcOp = z.enum(["+", "-", "*", "/", "//"]);
export type CalcOp = z.infer<typeof calcOp>;

export type FormulaDef =
  | { kind: "column"; column: string }
  | { kind: "value"; value: string }
  | { kind: "calc"; op: CalcOp; left: FormulaDef; right: FormulaDef }
  | { kind: "concat"; parts: FormulaDef[] }
  | { kind: "if"; branches: FormulaBranch[]; else: FormulaDef }
  | { kind: "fn"; fn: FormulaFn; args: FormulaDef[] };

/** 場合分けの 1 本。条件は式どうしの比較（意味は lib/ontology/filter.ts が唯一の定義）。 */
export type FormulaBranch = {
  when: { left: FormulaDef; op: CompareOpName; right: FormulaDef }[];
  then: FormulaDef;
};

export const formula: z.ZodType<FormulaDef> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("column"), column: z.string().min(1) }),
    z.object({ kind: z.literal("value"), value: z.string() }),
    z.object({ kind: z.literal("calc"), op: calcOp, left: formula, right: formula }),
    z.object({ kind: z.literal("concat"), parts: z.array(formula).min(1) }),
    z.object({
      kind: z.literal("if"),
      branches: z
        .array(
          z.object({
            when: z
              .array(z.object({ left: formula, op: compareOp.default("eq"), right: formula }))
              .min(1),
            then: formula,
          }),
        )
        .min(1),
      else: formula,
    }),
    z.object({ kind: z.literal("fn"), fn: formulaFn, args: z.array(formula).min(1) }),
  ]),
);

export const transformStep = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("filter"),
    // 演算子は絞り込み・検証と共通（lib/ontology/filter.ts が唯一の定義）。
    // ここだけ 3 種類しか無いと「検証で拾える条件が加工では書けない」ことになる。
    where: z
      .array(
        z.object({
          column: z.string().min(1),
          op: compareOp.default("eq"),
          value: z.string().default(""),
          /** value の代わりに別の列と比べる（納期 < 受注日 のような整合性）。 */
          valueColumn: z.string().optional(),
        }),
      )
      .min(1),
    match: matchMode,
  }),
  z.object({
    op: z.literal("cast"),
    casts: z.array(z.object({ column: z.string().min(1), type: attributeType })).min(1),
  }),
  z.object({
    op: z.literal("aggregate"),
    groupBy: z.array(z.string().min(1)).default([]),
    aggregations: z
      .array(
        z.object({
          fn: z.enum(["count", "sum", "avg", "min", "max"]),
          column: z.string().optional(),
          name: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    op: z.literal("join"),
    dataset: z.string().min(1),
    kind: z.enum(["inner", "left"]).default("left"),
    on: z.array(z.object({ left: z.string().min(1), right: z.string().min(1) })).min(1),
  }),
  z.object({
    op: z.literal("union"),
    dataset: z.string().min(1),
  }),
  z.object({
    op: z.literal("select"),
    columns: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    op: z.literal("rename"),
    renames: z.array(z.object({ from: z.string().min(1), to: z.string().min(1) })).min(1),
  }),
  z.object({
    op: z.literal("sort"),
    by: z.array(z.object({ column: z.string().min(1), order: z.enum(["asc", "desc"]).default("asc") })).min(1),
  }),
  z.object({
    op: z.literal("deduplicate"),
    columns: z.array(z.string().min(1)).default([]),
  }),
  z.object({
    op: z.literal("limit"),
    count: z.number().int().positive(),
  }),
  z.object({
    op: z.literal("fillNull"),
    fills: z.array(z.object({ column: z.string().min(1), value: z.string() })).min(1),
  }),
  z.object({
    op: z.literal("compute"),
    name: z.string().min(1),
    formula,
  }),
  z.object({
    op: z.literal("text"),
    fn: textFn,
    column: z.string().min(1),
    output: z.string().min(1),
    arg1: z.string().default(""),
    arg2: z.string().default(""),
  }),
  z.object({
    op: z.literal("math"),
    fn: mathFn,
    column: z.string().min(1),
    output: z.string().min(1),
    precision: z.number().int().default(0),
  }),
  z.object({
    op: z.literal("dateExtract"),
    fn: datePartFn,
    column: z.string().min(1),
    output: z.string().min(1),
  }),
]);
export type TransformStep = z.infer<typeof transformStep>;

/**
 * パイプラインの出力先。
 *
 * materializeInto を書くと「この計算結果を、その取込元データセットへ確定として
 * 書き戻す」関係を宣言したことになる（年次繰越・締め処理・スナップショット確定）。
 * 書き戻した行は実データになりパイプラインの管理から外れるため、以後に上流が
 * 変わると内容が古くなる。この宣言を手がかりに汎用の整合チェックが働く。
 */
const pipelineOutput = z.object({
  dataset: z.string().min(1), // 出力データセットID
  materializeInto: z.string().min(1).optional(), // 確定の書き戻し先（取込元データセットID）
});

export const pipelineDef = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("transform"),
    id: z.string().min(1),
    label: z.string().min(1),
    spec: transformSpec,
    output: pipelineOutput,
  }),
  z.object({
    kind: z.literal("graph"),
    id: z.string().min(1),
    label: z.string().min(1),
    graph: pipelineGraph,
    output: pipelineOutput,
  }),
  z.object({
    kind: z.literal("objectify"),
    id: z.string().min(1),
    label: z.string().min(1),
    source: z.string().min(1), // 入力データセットID
    target: z.string().min(1), // 生成/更新するオブジェクト型
    targetLabel: z.string().optional(), // 型を自動作成するときの表示名
    idColumn: z.string().min(1), // インスタンスIDにする列
    map: z
      .array(
        z.object({
          attribute: z.string().min(1),
          column: z.string().min(1),
          // 型を自動作成するときの属性の表示名。省略すると列名がそのまま表示名になる
          label: z.string().min(1).optional(),
        }),
      )
      .min(1),
    linkMap: z
      .array(z.object({ link: z.string().min(1), column: z.string().min(1) }))
      .default([]),
    /**
     * true にすると、元データから消えた行に対応するインスタンスも削除する（洗い替え）。
     * パイプラインが唯一の生成元である型（仕訳・伝票など）で使う。既定の false は
     * 「アプリ側で作ったインスタンスを消さない」従来どおりのマージ動作。
     */
    replace: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal("steps"),
    id: z.string().min(1),
    label: z.string().min(1),
    source: z.string().min(1), // 起点データセットID
    steps: z.array(transformStep).default([]), // 線形の加工ステップ
    output: pipelineOutput,
  }),
]);
export type PipelineDef = z.infer<typeof pipelineDef>;

/**
 * ワークショップ（業務アプリ/ダッシュボード）のウィジェット定義。
 * オントロジー型にバインドし、集計カード/表/グラフとして描画する。
 * stat=件数カード / table=オブジェクト表 / bar・pie=属性別件数グラフ。
 */
/** グラフの種類。分析（コンター）と業務アプリのウィジェットで共通の語彙にする。 */
const CHART_KINDS = [
  "bar", "column", "line", "area", "pie", "donut",
  "scatter", "treemap", "funnel", "stacked",
] as const;

/** 分析（コンター）のグラフ種別。数値カードは kpi と呼ぶ。 */
export const chartViz = z.enum([...CHART_KINDS, "kpi"]);
export type ChartViz = z.infer<typeof chartViz>;

/**
 * 業務アプリのウィジェット種別。数値カードは stat（定義側の名前）。
 * 画面が出せる種別とここがずれていると、追加はできるのに保存だけが
 * 「invalid input」で落ちる。CHART_KINDS を共有して、ずれないようにする。
 */
export const tileViz = z.enum(["stat", "table", "form", ...CHART_KINDS]);
export type TileViz = z.infer<typeof tileViz>;

/**
 * ウィジェットの集計方法。既定は件数。金額の合計・平均などを出すために属性を指定できる。
 * 会計（試算表・B/S・P/L）のように「件数ではなく金額」を見る業務では必須。
 */
export const tileMeasure = z.object({
  fn: z.enum(["count", "sum", "avg", "min", "max"]).default("count"),
  attribute: z.string().optional(), // count 以外で必須（数値属性）
});
export type TileMeasure = z.infer<typeof tileMeasure>;

/**
 * ウィジェット単位の絞り込み（同じオントロジー型から B/S と P/L を切り出す等）。
 * 検証ルール・選択肢の絞り込みと同じ `condition` を使う ―― 用途ごとに似た型を作ると、
 * 「検証では書ける条件がアプリでは書けない」ような穴が空く。
 */
export type TileFilter = ConditionDef;

/**
 * 1 つの条件（絞り込み・検証で共通）。意味は `lib/ontology/filter.ts` の compare が唯一の定義で、
 * オブジェクト（JS）でもデータセット（SQL）でも同じ結果になるようにしてある。
 * 同じ書式をどこでも使えることが狙いなので、用途ごとに似た型を増やさない。
 */
export const condition = z.object({
  attribute: z.string().min(1),
  op: z
    .enum([
      "eq",
      "ne",
      "contains",
      // 複数値のセル（複数選択の回答）に、その値が 1 つの値として入っているか
      "includes",
      "gt",
      "lt",
      "gte",
      "lte",
      "empty",
      "notEmpty",
    ])
    .default("eq"),
  value: z.string().default(""),
  /** value の代わりに別の属性・列と比べる（納期 < 受注日 のような整合性）。 */
  valueAttribute: z.string().optional(),
});
export type ConditionDef = z.infer<typeof condition>;

/**
 * 伝票入力（親子フォーム）の1項目。書き込み先のデータセット列に対応する。
 * 選択肢は別データセット（マスタ）から引ける＝勘定科目・取引先などのコード選択。
 */
export const formField = z.object({
  column: z.string().min(1),
  label: z.string().min(1),
  input: z.enum(["text", "number", "date", "select"]).default("text"),
  optionsFrom: z
    .object({
      dataset: z.string().min(1),
      valueColumn: z.string().min(1),
      labelColumn: z.string().min(1),
      /**
       * 選択肢に出す行の条件。マスタには「選ばせてはいけない行」が混ざる
       * （小計行、廃止したコード）。それを定義で外すための宣言で、
       * 業務ごとの事情をコードに持ち込まないための唯一の口。
       */
      where: z.array(condition).default([]),
    })
    .optional(),
  required: z.boolean().default(false),
});
export type FormField = z.infer<typeof formField>;

/**
 * 伝票入力の設定。1伝票＝N明細を1画面で入力し、指定した2列の合計が一致しないと
 * 登録できない（複式簿記の貸借一致。受発注の明細入力では balance を省略する）。
 */
export const tileForm = z.object({
  dataset: z.string().min(1), // 追加先データセット（取込元のみ）
  idColumn: z.string().min(1), // 行ID列（<伝票番号>-<行番号> を自動採番）
  groupColumn: z.string().min(1), // 伝票番号列（自動採番）
  groupPrefix: z.string().default("V"),
  lineColumn: z.string().optional(), // 行番号列
  header: z.array(formField).default([]), // 伝票共通の入力（全明細に同じ値を書く）
  lines: z.array(formField).min(1), // 明細ごとの入力
  balance: z.object({ left: z.string().min(1), right: z.string().min(1) }).optional(),
});
export type TileForm = z.infer<typeof tileForm>;

export const dashboardTile = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  viz: tileViz,
  object: z.string().min(1), // バインドする object type
  groupBy: z.string().optional(), // 集計キー属性（bar/pie）
  columns: z.array(z.string()).default([]), // 表示する属性（table）
  width: z.enum(["half", "full"]).default("half"), // レイアウト幅
  measure: tileMeasure.optional(), // 集計方法（stat/bar/pie。省略時は件数）
  filter: z.array(condition).default([]), // 表示対象の絞り込み（全viz）
  /** 絞り込みのつなぎ方（すべて／いずれか）。 */
  filterMatch: matchMode,
  /**
   * 並び順（table。省略時はID順）。
   * 複数指定できる ―― 「区分順、その中で科目コード順」のような並びは 1 列では作れず、
   * これまでは並び替え用の列をパイプラインで作るしかなかった。
   */
  sort: z
    .array(
      z.object({ attribute: z.string().min(1), order: z.enum(["asc", "desc"]).default("asc") }),
    )
    .default([]),
  limit: z.number().int().positive().max(500).optional(), // 表示件数（table。既定50）
  form: tileForm.optional(), // viz=form のときの入力設定
});
export type DashboardTile = z.infer<typeof dashboardTile>;

/**
 * 業務アプリの実行時パラメータ（会計年度の選択など）。選択肢は実データの値から作る。
 * タイルの絞り込み値に "$name" と書くと、選んだ値に置き換わる。
 * これが無いと「年度ごとにアプリを複製する」しかなくなる。
 */
export const dashboardParam = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]*$/), // 参照名（$name）
  label: z.string().min(1),
  object: z.string().min(1), // 選択肢を取り出す型
  attribute: z.string().min(1), // その属性の実在値が選択肢になる
  order: z.enum(["asc", "desc"]).default("desc"),
  defaultValue: z.string().optional(),
});
export type DashboardParam = z.infer<typeof dashboardParam>;

export const dashboardDef = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  /**
   * 束ね（どのワークショップのものか）。空なら「その他」。
   *
   * 1 つの業務は 1 画面では終わらない（会計なら仕訳入力・仕訳帳・試算表…）。
   * 束ねが無いと、増えるほど一覧がただ長くなって「どれを開けばよいか」が分からなくなる。
   * **コードで分類しない** ―― 何を同じ束ねにするかは業務の都合なので、定義で宣言する。
   */
  group: z.string().default(""),
  /** 一覧に出す一行説明（何をする画面か）。 */
  description: z.string().default(""),
  params: z.array(dashboardParam).default([]),
  tiles: z.array(dashboardTile),
});
export type DashboardDef = z.infer<typeof dashboardDef>;

/**
 * 派生ルール（Action）の宣言。特定業務に依存する「連鎖の中身」をここに置き、
 * コード（汎用ルールエンジン）からは一切ハードコードしない。
 * 例: order から via=[customer] を辿り、会員ランク→割引区分/額を導出。
 */
const ruleValue = z.union([z.string(), z.number()]);
export const ruleDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  target: z.string().min(1), // 算定対象オブジェクト type
  via: z.array(z.string()).default([]), // target から辿るリンク名の列
  sourceAttributes: z.array(z.string()), // 辿り着いたオブジェクトで読む属性（先頭の非空を採用）
  map: z.record(z.string(), z.record(z.string(), ruleValue)), // 源泉値 → {属性:値}
  default: z.record(z.string(), ruleValue), // 該当なしのとき設定する {属性:値}
});
export type RuleDef = z.infer<typeof ruleDef>;

/**
 * アクション（機能部品）の宣言。業務の操作（受付・審査・承認・通知…）を
 * 「対象オブジェクト・実行条件(when)・効果(set)」として部品化する。
 * 人/AI が状態に応じて呼び出せる。汎用エンジンが解釈し、コードに直書きしない。
 */
const actionValue = z.union([z.string(), z.number(), z.boolean()]);
export const actionDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1), // ボタン表示（例: 承認する）
  object: z.string().min(1), // 対象オブジェクト type
  when: z
    .array(z.object({ attribute: z.string(), equals: actionValue }))
    .default([]), // ガード: 現在の状態がこれに合うときだけ実行可
  set: z.array(z.object({ attribute: z.string(), value: actionValue })), // 効果
});
export type ActionDef = z.infer<typeof actionDef>;

/**
 * 業務フロー（合成部品）の宣言。既存のアクション部品を順に束ねて1部品にする。
 * 例: 申請の「一括処理」= [受付する → 承認する]。
 * 汎用の合成エンジンが順に実行し、各ステップは既存のガードで守られる。
 */
export const flowStep = z.object({ action: z.string().min(1) });
export const flowDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  object: z.string().min(1),
  steps: z.array(flowStep),
});
export type FlowDef = z.infer<typeof flowDef>;

/**
 * トリガー（自動化部品）の宣言。SaaS 王道の「(イベント × フィルタ) → 後続処理」パターン。
 * 「○○になったとき、既存のアクション/フローを自動実行する」を宣言的に表す。
 * イベント種別・効果種別はどちらも判別ユニオン＝**拡張ポイント**（種別を足すだけで増やせる）。
 * 汎用トリガーエンジン（lib/triggers/engine.ts）が解釈し、特定業務・状態名はコードに直書きしない。
 */
const triggerFilter = z.object({ attribute: z.string(), equals: actionValue });

/**
 * 発火イベント（拡張ポイント）。どれも効果の適用先となる対象オブジェクト型 `object` を持つ。
 * - object.created / object.changed: そのオブジェクトが作成/更新され、フィルタ条件を満たしたとき（インスタンス単位）
 * - dataset.updated: 監視データセット `dataset` が更新されたとき（対象型の全件を走査）
 * - webhook:  外部API連携で叩かれたとき（対象型の全件を走査）
 * - schedule: 定期監視（モックでは手動「今すぐ実行」で評価。対象型の全件を走査）
 */
export const triggerEvent = z.discriminatedUnion("on", [
  z.object({ on: z.literal("object.created"), object: z.string().min(1) }),
  z.object({ on: z.literal("object.changed"), object: z.string().min(1) }),
  z.object({
    on: z.literal("dataset.updated"),
    dataset: z.string().min(1),
    object: z.string().min(1),
  }),
  z.object({ on: z.literal("webhook"), object: z.string().min(1) }),
  z.object({
    on: z.literal("schedule"),
    object: z.string().min(1),
    every: z.enum(["hourly", "daily"]).default("hourly"),
  }),
]);
export type TriggerEvent = z.infer<typeof triggerEvent>;

/** 後続処理（効果, 拡張ポイント）。既存のアクション/フロー部品を再利用する。 */
export const triggerEffect = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("action"), action: z.string().min(1) }),
  z.object({ kind: z.literal("flow"), flow: z.string().min(1) }),
]);
export type TriggerEffect = z.infer<typeof triggerEffect>;

export const triggerDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  on: triggerEvent, // 発火イベント（＝いつ）
  when: z.array(triggerFilter).default([]), // フィルタ（＝どの状態のとき絞り込む）
  effect: triggerEffect, // 後続処理（＝何をする）
});
export type TriggerDef = z.infer<typeof triggerDef>;

/**
 * 帳票／通知（書類）の宣言。対象オブジェクトと「差し込み欄」の定義だけを持ち、
 * 値はレンダラが via リンクを辿って実データから解決する（文言・金額の直書きなし）。
 * 例: 請求書 = invoice から customer.name / order.total を差し込む。
 */
export const documentField = z.object({
  label: z.string().min(1), // 欄の表示名（例: 氏名）
  via: z.array(z.string()).default([]), // 対象から辿るリンク名の列（空=自身の属性）
  attribute: z.string().min(1), // 到達オブジェクトで読む属性名
});
export type DocumentField = z.infer<typeof documentField>;

export const documentDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1), // 帳票名（例: 請求書）
  object: z.string().min(1), // 対象オブジェクト type
  when: z
    .array(z.object({ attribute: z.string(), equals: actionValue }))
    .default([]), // 発行条件（例: status=承認済 のときだけ発行可）
  fields: z.array(documentField),
  note: z.string().optional(), // 文末の定型文言（任意）
});
export type DocumentDef = z.infer<typeof documentDef>;

/**
 * データコネクション（外部システム連携）の宣言。他システムの API を叩いて取得した行を
 * 取込先データセットへ同期する設定を、宣言的に持つ（Foundry の Data Connection / Sync 相当）。
 * コネクタ種別は判別ユニオン＝**拡張ポイント**（今回は rest を実装。将来 webhook/DB 等を追加）。
 * 汎用同期エンジン（lib/connections/engine.ts）が解釈し、特定システム名をコードに直書きしない。
 */
export const connectorConfig = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("rest"),
    url: z.string().url(),
    method: z.enum(["GET", "POST"]).default("GET"),
    headers: z
      .array(z.object({ key: z.string().min(1), value: z.string() }))
      .default([]), // 認証ヘッダ等（デモ用。本番は秘匿値を外部化すること）
    // レスポンスJSON中で行配列がある場所（"" = ルートが配列 / "records" = data.records のドット区切り）
    rowsPath: z.string().default(""),
    /**
     * 列にする項目を宣言する（空＝受信した項目を全部）。
     *
     * API の応答には入れ子や、こちらで使わない項目が混ざる。全部受けると
     * 入れ子が JSON 文字列のままセルに入り、**表として読めないものが黙って列になる**。
     * 何を列にするかは受信データに推し量らせず、定義で決める。
     * 宣言した項目が受信データに無ければ同期を止める（空欄で埋めない）。
     */
    fields: z.array(z.string().min(1)).default([]),
  }),
]);
export type ConnectorConfig = z.infer<typeof connectorConfig>;

/**
 * 送信設定（outbound）。双方向コネクションの外向き側。バインド先データセットの全行を
 * JSON で外部システムへ POST する。契機は「手動送信ボタン／スケジュール（schedule 流用）／
 * dataset.updated 連動（onDatasetUpdate）」。設定が無ければ受信のみの片方向。
 */
export const connectorOutbound = z.object({
  url: z.string().url(),
  method: z.enum(["POST", "PUT"]).default("POST"),
  headers: z.array(z.object({ key: z.string().min(1), value: z.string() })).default([]),
  onDatasetUpdate: z.boolean().default(false), // データセット更新時に自動送信
});
export type ConnectorOutbound = z.infer<typeof connectorOutbound>;

export const connectionDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1), // 同期名（例: Sync for "Kintone"."Comments"）
  source: connectorConfig, // 接続元（外部システム・受信）
  dataset: z.string().min(1), // 取込先/送信元データセット名（同名があれば更新／無ければ作成）
  schedule: z.enum(["manual", "hourly", "daily"]).default("manual"), // 実行スケジュール（定期はモック）
  // Transaction タイプ: snapshot=洗い替え（全上書き）/ append=追記
  transaction: z.enum(["snapshot", "append"]).default("snapshot"),
  outbound: connectorOutbound.optional(), // 送信設定（双方向にするとき）
});
export type ConnectionDef = z.infer<typeof connectionDef>;

/**
 * コンター（分析パス）の宣言。特定データセットを起点にステップを線形に連ねて探索的に分析する。
 * データ加工はパイプラインと同一仕様（TransformStep）を再利用し、グラフ化（chart）のみコンター固有。
 * 汎用エンジン（lib/contour/engine.ts）が sql-ops を線形合成する。
 */
export const contourChartStep = z.object({
  board: z.literal("chart"),
  viz: chartViz.default("bar"),
  title: z.string().optional(),
  groupBy: z.string().optional(),
  fn: z.enum(["count", "sum", "avg", "min", "max"]).default("count"),
  column: z.string().optional(),
  colorBy: z.string().optional(),   // stacked: 系列分割列
  xColumn: z.string().optional(),   // scatter: X軸列
  yColumn: z.string().optional(),   // scatter: Y軸列
});
export type ContourChartStep = z.infer<typeof contourChartStep>;

export const contourStep = z.union([transformStep, contourChartStep]);
export type ContourStep = z.infer<typeof contourStep>;

export const contourDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  source: z.string().min(1), // 起点データセットID
  steps: z.array(contourStep).default([]),
});
export type ContourDef = z.infer<typeof contourDef>;

export const lineageViewDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  nodeIds: z.array(z.string().min(1)).min(1),
  positions: z
    .record(z.string(), z.object({ x: z.number(), y: z.number() }))
    .default({}),
});
export type LineageViewDef = z.infer<typeof lineageViewDef>;

/** ロード済み・検証済みの全定義レジストリ（唯一の真実のメモリ表現） */
/**
 * 編集ロック（締め）。指定列の値が `until` 以下の行は追加・訂正・削除できない。
 *
 * 会計の月次・年次の締めが典型（entry_date が締め日以下なら動かせない）だが、
 * 業務非依存: 確定した期間やスナップショット済みの範囲を守るのに使う。
 * 締めた期を直したいときは、開いている期間に反対仕訳（赤伝）を立てる ――
 * 「一度締めた数字は動かさない」という原則をシステム側で担保する。
 */
export const editLockDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  dataset: z.string().min(1), // 対象の取込元データセットID
  column: z.string().min(1), // 判定に使う列（会計なら計上日）
  until: z.string().min(1), // この値以下は編集不可（文字列比較。ISO日付・期番号など）
  reason: z.string().optional(),
});
export type EditLockDef = z.infer<typeof editLockDef>;

/**
 * 帳票の共通見出し。帳簿には「どの組織の、いつの帳簿か」が要る。
 * 業務非依存なので、会計に限らずどの帳票にも同じものが載る。
 */
export const printSettingsDef = z.object({
  id: z.literal("print"),
  organization: z.string().default(""), // 発行元（法人名・団体名）
  note: z.string().default(""), // 欄外の注記
});
export type PrintSettingsDef = z.infer<typeof printSettingsDef>;

/**
 * 要件マップ（外部のマインドマップ）を型・属性に読み替える規約。
 *
 * ヒアリングの描き方は現場ごとに違う ―― ある会社は第1階層に「もの」を置き、別の会社は
 * そこに業務領域を置いて第2階層が「もの」になる。これをコードの分岐で吸収し始めると
 * 顧客が増えるたびに if が増えるので、**読み替え規約そのものを定義にする**。
 *
 * 型の推定語（「金額」→ number など）もここに置く。業務の語彙をコードに直書きしない
 * という原則の対象そのもので、日本語以外の現場では丸ごと差し替わる。
 *
 * 推定はあくまで下書き。確定は人が画面で行う（勝手に決めない）。
 */
export const requirementMappingDef = z.object({
  id: z.literal("requirement-mapping"),
  /** 何階層目のノードを「オブジェクト型」と読むか（ルート=0）。 */
  objectDepth: z.number().int().min(1).default(1),
  /** 何階層目のノードを「属性」と読むか。objectDepth より深いこと。 */
  attributeDepth: z.number().int().min(1).default(2),
  /** どの推定にも当たらなかった属性の型。 */
  defaultAttributeType: attributeType.default("string"),
  /** 表示名にこの語が含まれていたらこの型、という下書き規則（上から順に最初の一致）。 */
  typeHints: z
    .array(
      z.object({
        type: attributeType,
        contains: z.array(z.string().min(1)).min(1),
      }),
    )
    .default([]),
  /** 未チェックのチェックボックスを「まだ聞けていないこと」として issue 候補にする。 */
  issueFromUnchecked: z.boolean().default(true),
});
export type RequirementMappingDef = z.infer<typeof requirementMappingDef>;

/**
 * データの妥当性検証ルール。
 *
 * 取り込んだ値・入力された値そのものが妥当かを疑うための宣言。
 * 「貸借が一致するか」のような構造の検証は既にエンジンが持っているが、
 * 「借方科目なのに残高が貸方に立っている」のような **内容の妥当性** は
 * 業務ごとに違うので定義で足す（会計の知識をコードに入れない）。
 *
 * 見つけても自動では直さない。直すかどうかは人が決める ――
 * システムが勝手に辻褄を合わせると、今度はシステムを信じすぎることになる。
 */
export const checkDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  object: z.string().min(1), // 対象オブジェクト type
  when: z.array(condition).min(1), // 全部に当てはまるものを「疑わしい」とする
  severity: z.enum(["warn", "error"]).default("warn"),
  message: z.string().min(1), // 何がおかしいと考えられるか
  hint: z.string().optional(), // 確認・対処の手がかり
});
export type CheckDef = z.infer<typeof checkDef>;

export type OntologyRegistry = {
  objects: ObjectDef[];
  pipelines: PipelineDef[];
  dashboards: DashboardDef[];
  rules: RuleDef[];
  actions: ActionDef[];
  flows: FlowDef[];
  triggers: TriggerDef[];
  connections: ConnectionDef[];
  contours: ContourDef[];
  documents: DocumentDef[];
  lineageViews: LineageViewDef[];
  editLocks: EditLockDef[];
  printSettings: PrintSettingsDef;
  requirementMapping: RequirementMappingDef;
  checks: CheckDef[];
};

/** type → ObjectDef の索引を作る小ヘルパ（UI/ストア共通で使用） */
export function indexObjects(objects: ObjectDef[]): Record<string, ObjectDef> {
  return Object.fromEntries(objects.map((o) => [o.type, o]));
}
