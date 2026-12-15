import type {
  AttributeDef,
  AttributeType,
  FieldCalc,
  FieldKind,
  TileField,
} from "@/lib/ontology/schema";
import { MULTI_SEP, multiValues } from "@/lib/ontology/filter";

export type FieldGroup = "input" | "layout" | "record";

export type FieldInfo = {
  kind: FieldKind;
  label: string;
  group: FieldGroup;
  binds: boolean;
  storage?: AttributeType;
  choice?: boolean;
  multi?: boolean;
};

export const FIELD_INFO: readonly FieldInfo[] = [
  { kind: "label", label: "ラベル", group: "layout", binds: false },
  { kind: "text", label: "文字列（1行）", group: "input", binds: true, storage: "string" },
  { kind: "textarea", label: "文字列（複数行）", group: "input", binds: true, storage: "string" },
  { kind: "number", label: "数値", group: "input", binds: true, storage: "number" },
  { kind: "calc", label: "計算", group: "input", binds: false },
  { kind: "radio", label: "ラジオボタン", group: "input", binds: true, storage: "enum", choice: true },
  { kind: "checkbox", label: "チェックボックス", group: "input", binds: true, storage: "string", choice: true, multi: true },
  { kind: "multiselect", label: "複数選択", group: "input", binds: true, storage: "string", choice: true, multi: true },
  { kind: "dropdown", label: "ドロップダウン", group: "input", binds: true, storage: "enum", choice: true },
  { kind: "date", label: "日付", group: "input", binds: true, storage: "date" },
  { kind: "time", label: "時刻", group: "input", binds: true, storage: "string" },
  { kind: "datetime", label: "日時", group: "input", binds: true, storage: "string" },
  { kind: "file", label: "添付ファイル", group: "input", binds: true, storage: "string" },
  { kind: "link", label: "リンク", group: "input", binds: true, storage: "string" },
  { kind: "space", label: "スペース", group: "layout", binds: false },
  { kind: "rule", label: "罫線", group: "layout", binds: false },
  { kind: "group", label: "グループ", group: "layout", binds: false },
  { kind: "recordNo", label: "レコード番号", group: "record", binds: false },
  { kind: "creator", label: "作成者", group: "record", binds: false },
  { kind: "createdAt", label: "作成日時", group: "record", binds: false },
  { kind: "updater", label: "更新者", group: "record", binds: false },
  { kind: "updatedAt", label: "更新日時", group: "record", binds: false },
];

const BY_KIND = new Map(FIELD_INFO.map((i) => [i.kind, i]));

export function fieldInfo(kind: FieldKind): FieldInfo {
  const i = BY_KIND.get(kind);
  if (!i) throw new Error(`未知の入力項目: ${kind}`);
  return i;
}

export const bindsAttribute = (kind: FieldKind): boolean => fieldInfo(kind).binds;

export const isRecordField = (kind: FieldKind): boolean => fieldInfo(kind).group === "record";

export function attributeFits(kind: FieldKind, attr: Pick<AttributeDef, "type">): boolean {
  const info = fieldInfo(kind);
  if (!info.binds) return false;
  if (info.choice && !info.multi) return attr.type === "enum" || attr.type === "string";
  return attr.type === info.storage;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

function validDate(v: string): boolean {
  if (!DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function attributeValueError(
  type: AttributeType,
  options: readonly string[] | undefined,
  value: string,
): string | undefined {
  if (value === "") return undefined;
  switch (type) {
    case "number":
      return Number.isFinite(Number(value.replace(/,/g, ""))) && value.trim() !== ""
        ? undefined
        : "数値で入力してください";
    case "date":
      return validDate(value) ? undefined : "日付は 2026-01-31 の形で入力してください";
    case "boolean":
      return value === "true" || value === "false" ? undefined : "はい／いいえで入力してください";
    case "enum":
      return !options?.length || options.includes(value) ? undefined : "選択肢にない値です";
    default:
      return undefined;
  }
}

export function fieldValueError(kind: FieldKind, value: string): string | undefined {
  if (value === "") return undefined;
  switch (kind) {
    case "time":
      return TIME.test(value) ? undefined : "時刻は 09:30 の形で入力してください";
    case "datetime":
      return DATETIME.test(value) ? undefined : "日時は 2026-01-31 09:30 の形で入力してください";
    case "link":
      return /^(https?:\/\/|\/)\S+$/.test(value) ? undefined : "http:// か https:// で始まるリンクを入力してください";
    default:
      return undefined;
  }
}

export const splitMulti = (raw: string): string[] => multiValues(raw);
export const joinMulti = (values: readonly string[]): string => values.join(MULTI_SEP);

export function optionWithSeparator(options: readonly string[]): string | undefined {
  return options.find((o) => o.includes(MULTI_SEP));
}

export function evalCalc(
  calc: FieldCalc,
  attrs: Readonly<Record<string, unknown>>,
): number | undefined {
  const operand = (s: string): number | undefined => {
    const lit = Number(s.replace(/,/g, ""));
    if (s.trim() !== "" && Number.isFinite(lit) && /^[-+]?[\d.,]+$/.test(s.trim())) return lit;
    const raw = attrs[s];
    if (raw === undefined || raw === null || String(raw).trim() === "") return undefined;
    const n = Number(String(raw).replace(/,/g, ""));
    return Number.isFinite(n) ? n : undefined;
  };
  const l = operand(calc.left);
  const r = operand(calc.right);
  if (l === undefined || r === undefined) return undefined;
  switch (calc.op) {
    case "+":
      return l + r;
    case "-":
      return l - r;
    case "*":
      return l * r;
    case "/":
      return r === 0 ? undefined : l / r;
    case "//":
      return r === 0 ? undefined : Math.floor(l / r);
  }
}

export type FileRef = { id: string; name: string; size: number };

export function parseFiles(raw: unknown): FileRef[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (x): x is FileRef =>
        typeof x === "object" && x !== null &&
        typeof (x as FileRef).id === "string" &&
        typeof (x as FileRef).name === "string" &&
        typeof (x as FileRef).size === "number",
    );
  } catch {
    return [];
  }
}

export const stringifyFiles = (files: readonly FileRef[]): string =>
  files.length === 0 ? "" : JSON.stringify(files);

export type ColumnLike = { name: string; type: AttributeType };

export function fieldTileProblem(
  title: string,
  field: TileField,
  columns: readonly ColumnLike[],
  key?: { column: string; mode: "auto" | "column" },
): string | undefined {
  const info = fieldInfo(field.kind);
  const col = field.column ? columns.find((c) => c.name === field.column) : undefined;

  if (info.binds) {
    if (field.create) {
      if (field.column) return `${title}: 新しい項目として作る指定と、結びつける列は同時に決められません`;
      if (title.trim() === "") return `${title}: 新しい項目には名前（タイトル）が要ります`;
      if (columns.some((c) => c.name === title.trim()))
        return `${title}: 同じ名前の項目が入力先に既にあります。既存の項目に結びつけるか、名前を変えてください`;
    } else if (!field.column) {
      return `${title}: 結びつける項目を選ぶか、新しい項目として作ってください`;
    } else if (!col) {
      return `${title}: 項目 ${field.column} が入力先に無い`;
    } else if (!attributeFits(field.kind, col)) {
      return `${title}: ${info.label}は ${col.name}（${col.type}）には結びつけられません`;
    } else if (key?.mode === "auto" && col.name === key.column) {
      return `${title}: ${col.name} は自動採番の主キーです。入力欄は置けません（レコード番号を置いてください）`;
    }
  } else if (field.kind === "recordNo") {
    if (field.column || field.create) return `${title}: レコード番号は主キーを表します。列は指定しません`;
  } else if (field.column || field.create) {
    return `${title}: ${info.label}は項目に結びつけません`;
  }

  if (info.choice) {
    const choices = field.options;
    if (choices.length === 0) return `${title}: 選択肢が必要です`;
    if (new Set(choices).size !== choices.length) return `${title}: 選択肢が重複しています`;
    if (choices.some((c) => c.trim() === "")) return `${title}: 空の選択肢があります`;
    const bad = optionWithSeparator(choices);
    if (bad !== undefined) return `${title}: 選択肢に「${MULTI_SEP}」は使えません（${bad}）`;
  }

  if (field.kind === "calc") {
    if (!field.calc) return `${title}: 計算式が必要です`;
    for (const side of [field.calc.left, field.calc.right]) {
      const isNumber = /^[-+]?[\d.,]+$/.test(side.trim()) && Number.isFinite(Number(side.replace(/,/g, "")));
      if (isNumber) continue;
      const a = columns.find((x) => x.name === side);
      if (!a) return `${title}: 計算式の ${side} が入力先に無い`;
      if (a.type !== "number") return `${title}: 計算式の ${a.name} は数値ではありません`;
    }
  } else if (field.calc) {
    return `${title}: 計算式は計算項目だけに付けられます`;
  }
  return undefined;
}

export function columnForNewField(
  title: string,
  field: Pick<TileField, "kind">,
): ColumnLike {
  const info = fieldInfo(field.kind);
  if (!info.storage) throw new Error(`${info.label}は列を作りません`);
  return { name: title.trim(), type: info.storage === "enum" ? "string" : info.storage };
}

export type EntryFieldSpec = {
  column: string;
  kind: FieldKind;
  options: readonly string[];
  required: boolean;
};

export function normalizeEntryValues(
  columns: readonly ColumnLike[],
  fields: readonly EntryFieldSpec[],
  values: Readonly<Record<string, string>>,
  partial: boolean,
): { set: Record<string, string>; clear: string[]; errors: Record<string, string> } {
  const colByName = new Map(columns.map((c) => [c.name, c]));
  const specByCol = new Map(fields.map((f) => [f.column, f]));
  const set: Record<string, string> = {};
  const clear: string[] = [];
  const errors: Record<string, string> = {};

  for (const [name, raw] of Object.entries(values)) {
    const col = colByName.get(name);
    const spec = specByCol.get(name);
    if (!col) {
      errors[name] = "この項目は入力先にありません";
      continue;
    }
    if (!spec) {
      errors[name] = "この項目は、このアプリの入力欄にありません";
      continue;
    }
    const v = typeof raw === "string" ? raw : String(raw ?? "");
    if (v.trim() === "") {
      if (spec.required) errors[name] = `${name}は必須です`;
      else clear.push(name);
      continue;
    }
    const err =
      attributeValueError(col.type, undefined, v) ?? fieldValueError(spec.kind, v) ?? choiceError(spec, v);
    if (err) {
      errors[name] = err;
      continue;
    }
    set[name] = col.type === "number" ? String(Number(v.replace(/,/g, ""))) : v;
  }

  if (!partial)
    for (const f of fields)
      if (f.required && !(f.column in values) && !(f.column in errors))
        errors[f.column] = `${f.column}は必須です`;
  return { set, clear, errors };
}

function choiceError(spec: EntryFieldSpec, value: string): string | undefined {
  const info = fieldInfo(spec.kind);
  if (!info.choice) return undefined;
  const picked = info.multi ? splitMulti(value) : [value];
  return picked.every((p) => spec.options.includes(p)) ? undefined : "選択肢にない値です";
}
