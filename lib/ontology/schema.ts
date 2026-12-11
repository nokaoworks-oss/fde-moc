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
 * パイプライン定義（Gitの唯一の真実）。データの流れを宣言する。
 * - transform: データセット→データセット（単発の変換。出力先データセットIDを持つ）
 * - graph:     ノードグラフでの多段加工（出力先データセットIDを持つ）。
 *   直列しかない加工も「1 本道のグラフ」として同じ形で持つ ―― かつて線形専用の
 *   kind=steps を別に持っていたが、同じ加工の分岐がエンジンに二重にでき、
 *   グラフ側に足したステップが線形側で使えない（逆も同じ）状態になった。
 * - objectify: データセット→オントロジー（列→属性/ID/リンクをマッピングして
 *   オブジェクト型＋インスタンスを生成。パイプライン由来属性は再計算で洗い替え、
 *   アプリ/手入力の属性は保持＝origin分離）
 */
// padStart / padEnd は桁合わせ（0埋め）。結果は文字型になる ――
// 「007」を数値として持つと 7 に戻ってしまい、埋めた意味が消える。
export const textFn = z.enum(["trim", "upper", "lower", "left", "right", "substring", "replace", "length", "concat", "padStart", "padEnd"]);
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

/**
 * 加工ステップ。1 つの入力を受けて 1 つの出力を返す操作の全部。
 *
 * **線形のステップ列（kind=steps）とノードグラフ（kind=graph）が同じものを使う。**
 * かつてグラフ側は select/cast/aggregate を自前に宣言していて、同じ加工の分岐が
 * composeSteps と composeGraph に二重にあった。片方にステップを足すともう片方では
 * 書けない、という穴が静かに開くので 1 つに畳んである。
 *
 * ここに入るのは 1 入力のものだけ。2 入力の結合・ユニオンは下で別に宣言する ――
 * グラフでは相手を接続(edges)が供給するので、入力の数が構造の違いになる。
 */
const unaryStepOptions = [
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
] as const;
export const unaryStep = z.discriminatedUnion("op", unaryStepOptions);
export type UnaryStep = z.infer<typeof unaryStep>;

/**
 * 結合の指定（相手のデータセットは入れない）。
 * 線形のステップは相手を定義に書き、グラフは接続が相手を供給する ――
 * 相手の与え方だけが違うので、条件の形はここ 1 つにしておく。
 */
const joinCfg = {
  kind: z.enum(["inner", "left"]).default("left"),
  on: z.array(z.object({ left: z.string().min(1), right: z.string().min(1) })).min(1),
};

/** 2 入力のステップ（線形のステップ列用）。相手のデータセットIDを定義に書く。 */
const binaryStepOptions = [
  z.object({ op: z.literal("join"), dataset: z.string().min(1), ...joinCfg }),
  z.object({ op: z.literal("union"), dataset: z.string().min(1) }),
] as const;

/**
 * 線形のステップ列で使えるステップ（1 入力＋2 入力）。
 * 既存の defs（kind=steps）はこの形で保存されている。
 */
export const transformStep = z.discriminatedUnion("op", [
  ...unaryStepOptions,
  ...binaryStepOptions,
]);
export type TransformStep = z.infer<typeof transformStep>;

/**
 * ノードグラフ・パイプライン（Foundry Pipeline Builder 風）。
 *
 * ノードの操作は 4 種類しかない: 起点・1 入力のステップ・結合・ユニオン。
 * 加工の種類はステップ側（unaryStep）が持つので、ノードの種類は増えない。
 * ノードは入力を自分で持たず、接続(edges)が入力の配線を担う。
 * 汎用エンジン（lib/datasets/pipeline-graph.ts）が各ノードを SQL サブクエリとして合成する。
 */
export const graphNodeOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("source"), dataset: z.string().min(1) }),
  z.object({ op: z.literal("step"), step: unaryStep }),
  z.object({ op: z.literal("join"), ...joinCfg }),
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
]);
export type PipelineDef = z.infer<typeof pipelineDef>;

/**
 * 画面づくり（業務アプリ/ダッシュボード）のウィジェット定義。
 * オントロジー型にバインドし、集計カード/表/グラフとして描画する。
 * stat=件数カード / table=オブジェクト表 / bar・pie=属性別件数グラフ。
 */
/** グラフの種類。分析（分析ボード）と業務アプリのウィジェットで共通の語彙にする。 */
const CHART_KINDS = [
  "bar", "column", "line", "area", "pie", "donut",
  "scatter", "treemap", "funnel", "stacked",
] as const;

/** 分析（分析ボード）のグラフ種別。数値カードは kpi と呼ぶ。 */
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
   * 束ね（どのダッシュボードのものか）。空なら「その他」。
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
 * 外部データ接続（外部システム連携）の宣言。他システムの API を叩いて取得した行を
 * 取込先データセットへ同期する設定を、宣言的に持つ（Foundry の Data Connection / Sync 相当）。
 * コネクタ種別は判別ユニオン＝**拡張ポイント**（今回は rest を実装。将来 webhook/DB 等を追加）。
 * 汎用同期エンジン（lib/connections/engine.ts）が解釈し、特定システム名をコードに直書きしない。
 */
/**
 * 接続の HTTP ヘッダ 1 件。認証ヘッダはここを通る。
 *
 * **秘匿値を `value` に書かない。** 接続定義（`defs/connections/*.json`）は
 * Git 管理下にあるので、API キーを書くと **履歴に残り、消しても残る**。
 * 代わりに `valueFrom` に環境変数の名前を書き、値は `.env.local` 等に置く
 * （この基盤の合言葉 `FDEMOC_SERVICE_TOKEN` と同じ扱い）。
 *
 * 両方は書けない ―― どちらが効くか決まらないものを許すと、
 * 「設定したのに古い値が送られている」が静かに起きる。
 */
export const connectorHeader = z
  .object({
    key: z.string().min(1),
    /** 直接の値（秘匿でないものだけ。例: `Accept`）。 */
    value: z.string().default(""),
    /** 値を読み出す環境変数名。秘匿値はこちらを使う。 */
    valueFrom: z.string().min(1).optional(),
  })
  .refine((h) => !(h.valueFrom && h.value), {
    message: "値と環境変数名は同時に指定できません",
    path: ["value"],
  });
export type ConnectorHeader = z.infer<typeof connectorHeader>;

export const connectorConfig = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("rest"),
    url: z.string().url(),
    method: z.enum(["GET", "POST"]).default("GET"),
    headers: z
      .array(connectorHeader)
      .default([]), // 認証ヘッダ等。秘匿値は valueFrom（環境変数名）で外部化する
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
  /**
   * ファイル連携（受信）。外のスクリプトが置いたファイルを拾う。
   *
   * `dir` は **交換用の場所からの相対位置だけ**（`lib/exchange/path.ts` が確かめる）。
   * 任意のパスを書けると、定義を編集できる人がサーバ上の何でも読めてしまう。
   */
  z.object({
    kind: z.literal("file"),
    dir: z.string().min(1),
  }),
]);
export type ConnectorConfig = z.infer<typeof connectorConfig>;

/**
 * 送信設定（outbound）。双方向コネクションの外向き側。バインド先データセットの全行を
 * JSON で外部システムへ POST する。契機は「手動送信ボタン／スケジュール（schedule 流用）／
 * dataset.updated 連動（onDatasetUpdate）」。設定が無ければ受信のみの片方向。
 */
const restOutbound = z.object({
  kind: z.literal("rest"),
  url: z.string().url(),
  method: z.enum(["POST", "PUT"]).default("POST"),
  headers: z.array(connectorHeader).default([]),
  onDatasetUpdate: z.boolean().default(false), // データセット更新時に自動送信
});

/** ファイル連携（送信）。外のスクリプトが読める場所へ書き出す。 */
const fileOutbound = z.object({
  kind: z.literal("file"),
  dir: z.string().min(1),
  format: z.enum(["csv", "xlsx"]).default("csv"),
  onDatasetUpdate: z.boolean().default(false),
});

/**
 * 送信設定。`kind` が無い既存の定義は REST とみなす ――
 * 種別を足したせいで、動いている連携が読めなくなるのは避ける。
 */
export const connectorOutbound = z.preprocess(
  (v) => (v && typeof v === "object" && !("kind" in v) ? { ...v, kind: "rest" } : v),
  z.discriminatedUnion("kind", [restOutbound, fileOutbound]),
);
export type ConnectorOutbound = z.infer<typeof connectorOutbound>;

/**
 * 外部データ接続。**受信だけ・送信だけ・両方のどれでもよい。**
 *
 * 以前は受信（`source`）が必須だった。そのため「こちらの表を外部へ送るだけ」を
 * 作りたい人が、使いもしない受信先を書かされていた ―― 書かされた設定は誰も
 * 管理しないので、やがて壊れたまま残る。
 *
 * 向きは `direction()` で判定する。`refine` で **どちらも無い接続を弾く**
 * ―― 向きの無い接続は何もしないのに一覧に並び、「動いていない」と
 * 「動くはずがない」の区別がつかなくなる。
 */
export const connectionDef = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1), // 同期名（例: Sync for "Kintone"."Comments"）
    source: connectorConfig.optional(), // 接続元（外部システム・受信）。送信だけなら無し
    dataset: z.string().min(1), // 取込先/送信元データセット名（同名があれば更新／無ければ作成）
    schedule: z.enum(["manual", "hourly", "daily"]).default("manual"), // 実行スケジュール（定期はモック）
    // Transaction タイプ: snapshot=洗い替え（全上書き）/ append=追記（受信のときだけ効く）
    transaction: z.enum(["snapshot", "append"]).default("snapshot"),
    outbound: connectorOutbound.optional(), // 送信設定。受信だけなら無し
  })
  .refine((c) => c.source || c.outbound, {
    message: "受信と送信のどちらも設定されていません",
  });

/** その接続がどちら向きか。画面・実行・検証はこれを見る（各所で条件を書かない）。 */
export function connectionDirection(c: {
  source?: unknown;
  outbound?: unknown;
}): "in" | "out" | "both" {
  if (c.source && c.outbound) return "both";
  return c.source ? "in" : "out";
}
export type ConnectionDef = z.infer<typeof connectionDef>;

/**
 * 健全性チェックの宣言（Foundry の Health checks）。
 *
 * `defs/checks`（中身の妥当性）とは **見ているものが違う** ―― こちらは
 * 「最後のビルドは成功したか」「時間がかかりすぎていないか」「古くなっていないか」。
 *
 * **見つけても自動では直さない。** 挙げるだけで、作り直すかは人が決める。
 */
export const healthRule = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("lastBuild") }),
  z.object({ kind: z.literal("buildDuration"), maxMs: z.number().int().positive() }),
  z.object({ kind: z.literal("freshness"), maxAgeHours: z.number().positive() }),
  z.object({ kind: z.literal("upToDate") }),
]);
export type HealthRuleDef = z.infer<typeof healthRule>;

export const healthCheckDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** 見張る対象のデータセット id。 */
  target: z.string().min(1),
  rules: z.array(healthRule).min(1),
});
export type HealthCheckDef = z.infer<typeof healthCheckDef>;

/**
 * スケジュールの宣言。対象データセットを定期的に作り直す。
 *
 * **実行履歴は defs に持たない。** defs は Git で管理する設定で、履歴は実行のたびに
 * 増える実績。混ぜると、設定を直すたびに履歴の差分が出て、何を変えたのか読めなくなる。
 * 履歴は `lib/schedules/store.ts`（DuckDB）に置く。
 *
 * **「何時に動くか」はここに宣言するだけで、時計は持たない。** 手元で動かす前提の
 * 基盤なので、常駐の時計を持つと「アプリを閉じている間は動かない」を説明し続ける
 * ことになる。画面の「今すぐ実行」で評価する（連携の schedule と同じ扱い）。
 */
export const scheduleDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** 作り直す対象のデータセット id。上流が変わっていなければ何もしない。 */
  target: z.string().min(1),
  every: z.enum(["hourly", "daily", "weekly"]).default("daily"),
  /** 止めている間に起きたことは引き継がない（再開時にまとめて流さない）。 */
  paused: z.boolean().default(false),
});
export type ScheduleDef = z.infer<typeof scheduleDef>;

/**
 * ビューの宣言。**行を持たないデータセット**で、読み取るたびに元データセットの
 * 和集合として合成される。コピーしないので、元が変われば次に読んだ瞬間に反映される。
 *
 * パイプラインの **入力には使えるが、出力には使えない**（`lib/datasets/store.ts` が拒否する）。
 * 出力にすると、指し示す先と書き込む先が同じになり、何を指しているのかが決まらなくなる。
 *
 * 主キーを決めると重複排除する。どの行を残すかは `resolveBy` の値が大きいほう
 * ―― 更新日時の列を入れておけば「最新を残す」になる。**根拠を宣言せずに
 * 重複排除だけ有効にしない**（どれが残るか決まらないまま件数だけ減る）。
 */
export const viewDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** 元データセットの id。1 件以上。列名と型の組み合わせが揃っている必要がある。 */
  sources: z.array(z.string().min(1)).min(1),
  /** 主キー列。空なら重複排除しない（ただの和集合）。 */
  primaryKey: z.array(z.string().min(1)).default([]),
  /** 主キーが重複したとき、どの行を残すかの根拠。値が大きい行を残す。 */
  resolveBy: z.array(z.string().min(1)).default([]),
  /** 真なら行を除外する論理削除の列。重複排除で残った行の値だけを見る。 */
  deleteColumn: z.string().min(1).optional(),
}).refine((v) => !v.deleteColumn || v.primaryKey.length > 0, {
  // 主キーが無いと「どの行が残ったか」が決まらず、削除列を見るべき行も決まらない。
  // 黙って無視すると、消したはずの行が出続ける。受け取らずに弾く。
  message: "削除列を使うには主キーが必要です",
  path: ["deleteColumn"],
}).refine((v) => v.primaryKey.length === 0 || v.resolveBy.length > 0, {
  // 根拠なしに重複排除だけ効かせると、どれが残るか決まらないまま件数だけ減る。
  message: "重複排除には、どの行を残すかの根拠（resolveBy）が必要です",
  path: ["resolveBy"],
});
export type ViewDef = z.infer<typeof viewDef>;

/**
 * 分析ボード（分析パス）の宣言。特定データセットを起点にステップを線形に連ねて探索的に分析する。
 * データ加工はパイプラインと同一仕様（TransformStep）を再利用し、グラフ化（chart）のみ分析ボード固有。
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

/**
 * 分析の「パス」（Foundry Contour のパス）。起点にボードを上から順に積んだ 1 本道。
 *
 * **分岐はパスを分けて行う。** 1 本のパスは直線のままで、別のパスの末尾を
 * 自分の起点にできる。パイプラインのように線をつながないのは、分析が
 * 「試した順に積んでいく」作業だから ―― 積んだ順が消えると、なぜその絞り込みを
 * したのかが後から辿れない。パイプラインは完成した流れを描くので向きが逆になる。
 */
export const contourPath = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** 起点。データセットか、同じ分析の別パスの末尾。 */
  from: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("dataset"), dataset: z.string().min(1) }),
    z.object({ kind: z.literal("path"), path: z.string().min(1) }),
  ]),
  steps: z.array(contourStep).default([]),
});
export type ContourPathDef = z.infer<typeof contourPath>;

export const contourDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  paths: z.array(contourPath).min(1),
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
  checks: CheckDef[];
};

/** type → ObjectDef の索引を作る小ヘルパ（UI/ストア共通で使用） */
export function indexObjects(objects: ObjectDef[]): Record<string, ObjectDef> {
  return Object.fromEntries(objects.map((o) => [o.type, o]));
}
