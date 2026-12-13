import type {
  AttributeDef,
  AttributeType,
  FieldCalc,
  FieldKind,
  TileField,
} from "@/lib/ontology/schema";
import { MULTI_SEP, multiValues } from "@/lib/ontology/filter";

/**
 * 業務アプリの入力項目の性質（純関数・副作用なし）。
 *
 * 項目の種類ごとの違い（保存する型・選択肢の有無・どの属性に結びつけられるか・値の形）を
 * **ここ 1 か所に持つ**。画面（部品パレット・設定・入力欄）もサーバー（保存時の検証）も
 * ここから引く。種類ごとの `if` を画面に散らすと、片方だけ直して食い違う。
 *
 * 値はすべて文字列で持つ（属性は JSON で保存され、取り込みも文字列。型は宣言で決める）。
 */

export type FieldGroup = "input" | "layout" | "record";

export type FieldInfo = {
  kind: FieldKind;
  /** 部品パレットに出す名前 */
  label: string;
  group: FieldGroup;
  /** 属性に結びつけて、値を書き換える（false なら表示だけ・値を持たない） */
  binds: boolean;
  /** 新しい項目を足すときに作る属性の型 */
  storage?: AttributeType;
  /** 選択肢を持つ */
  choice?: boolean;
  /** 値が複数（`;` 区切り） */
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

/** 値を持つ入力項目か（レコードの値を読み書きする）。 */
export const bindsAttribute = (kind: FieldKind): boolean => fieldInfo(kind).binds;

/** レコード全体の情報（番号・作成/更新）を出す項目か。 */
export const isRecordField = (kind: FieldKind): boolean => fieldInfo(kind).group === "record";

/**
 * その属性に、この種類の項目を結びつけてよいか。
 * 型が合わない属性に結びつけると、保存のたびに値が弾かれる（または黙って壊れる）。
 */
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

/**
 * 値の検証。**属性の宣言された型**で決める（サーバーの保存時もこれを通す）。
 * 空は検証しない（必須かどうかは別に見る）。返すのは人に見せる理由、問題なければ undefined。
 */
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

/** 項目の種類ごとの書式の検証（画面の入力欄用）。時刻・日時・リンクは文字列で持つので、ここで見る。 */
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

/** 複数選択の値を配列に／配列を値に（区切りは filter.ts の MULTI_SEP と同じ）。 */
export const splitMulti = (raw: string): string[] => multiValues(raw);
export const joinMulti = (values: readonly string[]): string => values.join(MULTI_SEP);

/**
 * 選択肢の値に区切り文字を含めてはいけない（複数値のセルが壊れる）。
 * 見つけたら、その値を返す。
 */
export function optionWithSeparator(options: readonly string[]): string | undefined {
  return options.find((o) => o.includes(MULTI_SEP));
}

/**
 * 計算項目の値。左右は属性名か数値。**計算できないときは空（undefined）** ―
 * 0 割りや数値でない値を 0 にすると、誤りが画面から消える。
 */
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

/** 添付ファイルの値（属性には JSON の配列で持つ）。壊れていたら空。 */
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

/** 入力先の列（名前・型）。データセットの列の定義と同じ形。 */
export type ColumnLike = { name: string; type: AttributeType };

/**
 * 入力項目ウィジェットの設定の問題（保存前の検証）。問題なければ undefined。
 * 壊れた項目を定義に書かない ―― 書いてしまうと、開くたびに入力欄が壊れる。
 *
 * `columns` は入力先データセットの列。`keyColumn` は主キー列（`keyMode` が auto のとき、
 * 主キーは番号を採るので、人が入力する項目は結びつけられない）。
 */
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
    // レコード番号 = 主キーの値。結びつける列は主キーに固定（指定は要らない）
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

/** 「新しい項目として作る」指定から、足す列を作る。列名はタイトルそのまま（取込の列名と同じ作り）。 */
export function columnForNewField(
  title: string,
  field: Pick<TileField, "kind">,
): ColumnLike {
  const info = fieldInfo(field.kind);
  if (!info.storage) throw new Error(`${info.label}は列を作りません`);
  return { name: title.trim(), type: info.storage === "enum" ? "string" : info.storage };
}

/**
 * 画面から送られた値を、入力先の列に照らして保存できる形にする（サーバーで必ず通す）。
 *
 * 画面の検証は親切のためで、**信用しない**。API は画面以外からも呼べる。
 * 書いてよいのは、アプリの項目として置かれた列だけ（`fields`）。置かれていない列・定義に無い列は
 * 誤りとして返す（黙って捨てると綴り違いに気づけない）。
 * 返すのは書く値（set。保存は文字列）・消す列（clear）・列ごとの誤り。1 つでも誤りがあれば保存しない。
 */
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
  /** 更新のとき true。更新では、送られなかった必須項目は「変えない」ので咎めない。 */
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

  // 新規は、必須の入力欄が送られていなければ止める（空のまま登録させない）
  if (!partial)
    for (const f of fields)
      if (f.required && !(f.column in values) && !(f.column in errors))
        errors[f.column] = `${f.column}は必須です`;
  return { set, clear, errors };
}

/** 選択肢のある項目は、選択肢の中の値だけ（複数選択は 1 つずつ）。 */
function choiceError(spec: EntryFieldSpec, value: string): string | undefined {
  const info = fieldInfo(spec.kind);
  if (!info.choice) return undefined;
  const picked = info.multi ? splitMulti(value) : [value];
  return picked.every((p) => spec.options.includes(p)) ? undefined : "選択肢にない値です";
}
