import { z } from "zod";

export const attributeType = z.enum([
  "string",
  "number",
  "date",
  "boolean",
  "enum",
]);
export type AttributeType = z.infer<typeof attributeType>;

export const attributeOrigin = z.enum([
  "seed",
  "ai",
  "manual",
  "pipeline",
  "requirement",
]);
export type AttributeOrigin = z.infer<typeof attributeOrigin>;

export const defSource = z.object({
  system: z.string().min(1),
  documentId: z.string().min(1),
  nodeId: z.string().min(1),
  documentLabel: z.string().optional(),
  text: z.string().optional(),
});
export type DefSource = z.infer<typeof defSource>;

export const attributeDef = z.object({
  name: z.string().min(1),
  label: z.string().min(1),
  type: attributeType,
  required: z.boolean().optional(),
  options: z.array(z.string()).optional(),
  pii: z.boolean().optional(),
  origin: attributeOrigin.default("seed"),
  description: z.string().optional(),
  source: defSource.optional(),
});
export type AttributeDef = z.infer<typeof attributeDef>;

export const linkDef = z.object({
  name: z.string().min(1),
  label: z.string().min(1),
  to: z.string().min(1),
  cardinality: z.enum(["one", "many"]).default("one"),
  source: defSource.optional(),
});
export type LinkDef = z.infer<typeof linkDef>;

export const objectDef = z.object({
  type: z.string().min(1),
  label: z.string().min(1),
  icon: z.string().optional(),
  titleAttribute: z.string().optional(),
  attributes: z.array(attributeDef),
  links: z.array(linkDef).default([]),
  source: defSource.optional(),
});
export type ObjectDef = z.infer<typeof objectDef>;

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

export const matchMode = z.enum(["all", "any"]).default("all");
export type MatchModeName = z.infer<typeof matchMode>;

export const transformSpec = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("select"),
    source: z.string().min(1),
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
          column: z.string().optional(),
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

export const textFn = z.enum(["trim", "upper", "lower", "left", "right", "substring", "replace", "length", "concat", "padStart", "padEnd"]);
export type TextFn = z.infer<typeof textFn>;

export const mathFn = z.enum(["round", "abs", "ceil", "floor"]);
export type MathFn = z.infer<typeof mathFn>;

export const datePartFn = z.enum(["year", "month", "day", "dayofweek"]);
export type DatePartFn = z.infer<typeof datePartFn>;

export const formulaFn = z.enum([
  "year",
  "month",
  "day",
  "yearMonth",
  "dateDiffDays",
  "round",
  "abs",
  "min",
  "max",
  "length",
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

const unaryStepOptions = [
  z.object({
    op: z.literal("filter"),
    where: z
      .array(
        z.object({
          column: z.string().min(1),
          op: compareOp.default("eq"),
          value: z.string().default(""),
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

const joinCfg = {
  kind: z.enum(["inner", "left"]).default("left"),
  on: z.array(z.object({ left: z.string().min(1), right: z.string().min(1) })).min(1),
};

const binaryStepOptions = [
  z.object({ op: z.literal("join"), dataset: z.string().min(1), ...joinCfg }),
  z.object({ op: z.literal("union"), dataset: z.string().min(1) }),
] as const;

export const transformStep = z.discriminatedUnion("op", [
  ...unaryStepOptions,
  ...binaryStepOptions,
]);
export type TransformStep = z.infer<typeof transformStep>;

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
  handle: z.enum(["left", "right"]).optional(),
});
export const pipelineGraph = z.object({
  nodes: z.array(graphNode),
  edges: z.array(graphEdge),
  outputNode: z.string().min(1),
});
export type PipelineGraph = z.infer<typeof pipelineGraph>;

const pipelineOutput = z.object({
  dataset: z.string().min(1),
  materializeInto: z.string().min(1).optional(),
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
    source: z.string().min(1),
    target: z.string().min(1),
    targetLabel: z.string().optional(),
    idColumn: z.string().min(1),
    map: z
      .array(
        z.object({
          attribute: z.string().min(1),
          column: z.string().min(1),
          label: z.string().min(1).optional(),
        }),
      )
      .min(1),
    linkMap: z
      .array(z.object({ link: z.string().min(1), column: z.string().min(1) }))
      .default([]),
    replace: z.boolean().default(false),
  }),
]);
export type PipelineDef = z.infer<typeof pipelineDef>;

const CHART_KINDS = [
  "bar", "column", "line", "area", "pie", "donut",
  "scatter", "treemap", "funnel", "stacked",
] as const;

export const chartViz = z.enum([...CHART_KINDS, "kpi"]);
export type ChartViz = z.infer<typeof chartViz>;

export const tileViz = z.enum(["stat", "table", "form", "field", ...CHART_KINDS]);
export type TileViz = z.infer<typeof tileViz>;

export const tileMeasure = z.object({
  fn: z.enum(["count", "sum", "avg", "min", "max"]).default("count"),
  attribute: z.string().optional(),
});
export type TileMeasure = z.infer<typeof tileMeasure>;

export type TileFilter = ConditionDef;

export const condition = z.object({
  attribute: z.string().min(1),
  op: z
    .enum([
      "eq",
      "ne",
      "contains",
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
  valueAttribute: z.string().optional(),
});
export type ConditionDef = z.infer<typeof condition>;

export const formField = z.object({
  column: z.string().min(1),
  label: z.string().min(1),
  input: z.enum(["text", "number", "date", "select"]).default("text"),
  optionsFrom: z
    .object({
      dataset: z.string().min(1),
      valueColumn: z.string().min(1),
      labelColumn: z.string().min(1),
      where: z.array(condition).default([]),
    })
    .optional(),
  required: z.boolean().default(false),
});
export type FormField = z.infer<typeof formField>;

export const tileForm = z.object({
  dataset: z.string().min(1),
  idColumn: z.string().min(1),
  groupColumn: z.string().min(1),
  groupPrefix: z.string().default("V"),
  lineColumn: z.string().optional(),
  header: z.array(formField).default([]),
  lines: z.array(formField).min(1),
  balance: z.object({ left: z.string().min(1), right: z.string().min(1) }).optional(),
});
export type TileForm = z.infer<typeof tileForm>;

export const FIELD_KINDS = [
  "label", "text", "textarea", "number", "calc", "radio", "checkbox", "multiselect",
  "dropdown", "date", "time", "datetime", "file", "link", "space", "rule", "group",
  "recordNo", "creator", "createdAt", "updater", "updatedAt",
] as const;
export const fieldKind = z.enum(FIELD_KINDS);
export type FieldKind = z.infer<typeof fieldKind>;

export const fieldCalc = z.object({
  left: z.string().min(1),
  op: calcOp,
  right: z.string().min(1),
});
export type FieldCalc = z.infer<typeof fieldCalc>;

export const tileField = z.object({
  kind: fieldKind,
  column: z.string().optional(),
  options: z.array(z.string()).default([]),
  required: z.boolean().default(false),
  calc: fieldCalc.optional(),
  create: z.boolean().default(false),
});
export type TileField = z.infer<typeof tileField>;

export const dashboardTile = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  viz: tileViz,
  object: z.string().min(1),
  groupBy: z.string().optional(),
  columns: z.array(z.string()).default([]),
  width: z.enum(["half", "full"]).default("half"),
  measure: tileMeasure.optional(),
  filter: z.array(condition).default([]),
  filterMatch: matchMode,
  sort: z
    .array(
      z.object({ attribute: z.string().min(1), order: z.enum(["asc", "desc"]).default("asc") }),
    )
    .default([]),
  limit: z.number().int().positive().max(500).optional(),
  form: tileForm.optional(),
  field: tileField.optional(),
});
export type DashboardTile = z.infer<typeof dashboardTile>;

export const dashboardParam = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().min(1),
  object: z.string().min(1),
  attribute: z.string().min(1),
  order: z.enum(["asc", "desc"]).default("desc"),
  defaultValue: z.string().optional(),
});
export type DashboardParam = z.infer<typeof dashboardParam>;

export const appEntry = z.object({
  dataset: z.string().min(1),
  key: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("auto"), prefix: z.string().max(20).default("") }),
    z.object({ mode: z.literal("column") }),
  ]),
});
export type AppEntry = z.infer<typeof appEntry>;

export const appPurpose = z.enum(["view", "entry"]);
export type AppPurpose = z.infer<typeof appPurpose>;

export const dashboardDef = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  purpose: appPurpose.default("view"),
  entry: appEntry.optional(),
  group: z.string().default(""),
  description: z.string().default(""),
  params: z.array(dashboardParam).default([]),
  tiles: z.array(dashboardTile),
});
export type DashboardDef = z.infer<typeof dashboardDef>;

const ruleValue = z.union([z.string(), z.number()]);
export const ruleDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  target: z.string().min(1),
  via: z.array(z.string()).default([]),
  sourceAttributes: z.array(z.string()),
  map: z.record(z.string(), z.record(z.string(), ruleValue)),
  default: z.record(z.string(), ruleValue),
});
export type RuleDef = z.infer<typeof ruleDef>;

const actionValue = z.union([z.string(), z.number(), z.boolean()]);
export const actionDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  object: z.string().min(1),
  when: z
    .array(z.object({ attribute: z.string(), equals: actionValue }))
    .default([]),
  set: z.array(z.object({ attribute: z.string(), value: actionValue })),
});
export type ActionDef = z.infer<typeof actionDef>;

export const flowStep = z.object({ action: z.string().min(1) });
export const flowDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  object: z.string().min(1),
  steps: z.array(flowStep),
});
export type FlowDef = z.infer<typeof flowDef>;

const triggerFilter = z.object({ attribute: z.string(), equals: actionValue });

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

export const triggerEffect = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("action"), action: z.string().min(1) }),
  z.object({ kind: z.literal("flow"), flow: z.string().min(1) }),
]);
export type TriggerEffect = z.infer<typeof triggerEffect>;

export const triggerDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  on: triggerEvent,
  when: z.array(triggerFilter).default([]),
  effect: triggerEffect,
});
export type TriggerDef = z.infer<typeof triggerDef>;

export const documentField = z.object({
  label: z.string().min(1),
  via: z.array(z.string()).default([]),
  attribute: z.string().min(1),
});
export type DocumentField = z.infer<typeof documentField>;

export const documentDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  object: z.string().min(1),
  when: z
    .array(z.object({ attribute: z.string(), equals: actionValue }))
    .default([]),
  fields: z.array(documentField),
  note: z.string().optional(),
});
export type DocumentDef = z.infer<typeof documentDef>;

export const connectorHeader = z
  .object({
    key: z.string().min(1),
    value: z.string().default(""),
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
      .default([]),
    rowsPath: z.string().default(""),
    fields: z.array(z.string().min(1)).default([]),
  }),
  z.object({
    kind: z.literal("file"),
    dir: z.string().min(1),
  }),
]);
export type ConnectorConfig = z.infer<typeof connectorConfig>;

const restOutbound = z.object({
  kind: z.literal("rest"),
  url: z.string().url(),
  method: z.enum(["POST", "PUT"]).default("POST"),
  headers: z.array(connectorHeader).default([]),
  onDatasetUpdate: z.boolean().default(false),
});

const fileOutbound = z.object({
  kind: z.literal("file"),
  dir: z.string().min(1),
  format: z.enum(["csv", "xlsx"]).default("csv"),
  onDatasetUpdate: z.boolean().default(false),
});

export const connectorOutbound = z.preprocess(
  (v) => (v && typeof v === "object" && !("kind" in v) ? { ...v, kind: "rest" } : v),
  z.discriminatedUnion("kind", [restOutbound, fileOutbound]),
);
export type ConnectorOutbound = z.infer<typeof connectorOutbound>;

export const connectionDef = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    source: connectorConfig.optional(),
    dataset: z.string().min(1),
    schedule: z.enum(["manual", "hourly", "daily"]).default("manual"),
    transaction: z
      .enum(["replace", "append", "merge", "snapshot"])
      .default("replace")
      .transform((v) => (v === "snapshot" ? ("replace" as const) : v)),
    outbound: connectorOutbound.optional(),
  })
  .refine((c) => c.source || c.outbound, {
    message: "受信と送信のどちらも設定されていません",
  });

export function connectionDirection(c: {
  source?: unknown;
  outbound?: unknown;
}): "in" | "out" | "both" {
  if (c.source && c.outbound) return "both";
  return c.source ? "in" : "out";
}
export type ConnectionDef = z.infer<typeof connectionDef>;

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
  target: z.string().min(1),
  rules: z.array(healthRule).min(1),
});
export type HealthCheckDef = z.infer<typeof healthCheckDef>;

export const scheduleDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  target: z.string().min(1),
  every: z.enum(["hourly", "daily", "weekly"]).default("daily"),
  paused: z.boolean().default(false),
});
export type ScheduleDef = z.infer<typeof scheduleDef>;


export const contourChartStep = z.object({
  board: z.literal("chart"),
  viz: chartViz.default("bar"),
  title: z.string().optional(),
  groupBy: z.string().optional(),
  fn: z.enum(["count", "sum", "avg", "min", "max"]).default("count"),
  column: z.string().optional(),
  colorBy: z.string().optional(),
  xColumn: z.string().optional(),
  yColumn: z.string().optional(),
});
export type ContourChartStep = z.infer<typeof contourChartStep>;

export const contourStep = z.union([transformStep, contourChartStep]);
export type ContourStep = z.infer<typeof contourStep>;

export const contourPath = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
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

export const editLockDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  dataset: z.string().min(1),
  column: z.string().default(""),
  until: z.string().default(""),
  reason: z.string().optional(),
});
export type EditLockDef = z.infer<typeof editLockDef>;

export const printSettingsDef = z.object({
  id: z.literal("print"),
  organization: z.string().default(""),
  note: z.string().default(""),
});
export type PrintSettingsDef = z.infer<typeof printSettingsDef>;


export const checkDef = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  object: z.string().min(1),
  when: z.array(condition).min(1),
  severity: z.enum(["warn", "error"]).default("warn"),
  message: z.string().min(1),
  hint: z.string().optional(),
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

export function indexObjects(objects: ObjectDef[]): Record<string, ObjectDef> {
  return Object.fromEntries(objects.map((o) => [o.type, o]));
}
