import { z } from "zod";
import type { AttributeDef, AttributeType, ObjectDef } from "@/lib/ontology/schema";
import type { CompareOp } from "@/lib/ontology/filter";

/**
 * オントロジーの一覧の「並び替え・絞り込み・統計値」の指定（純関数・クライアントにも渡せる）。
 *
 * **指定は URL に持つ**（`?sort=&dir=&f=&stat=`）。画面の状態にすると戻る・共有が効かず、
 * JS 無しで動かない。サーバーが URL を読んで SQL で絞る ―― 一覧は全行を読まない。
 *
 * 絞り込みは `f=列:演算子:値` を必要なだけ繰り返す（すべて and）。値に `:` が入ってよい
 * （最初の 2 つの `:` までを列と演算子として読む）。
 *
 * `in` は表計算の「値の一覧から選ぶ」フィルター。値は **文字列の JSON 配列**
 * （`f=sex:in:["男","女"]`）。空の文字列は「空白」の行を表す。
 */

/** 一覧で選べる演算子。`filter.ts` の CompareOp の部分集合（意味は filter.ts と同じ）。 */
export type ListOp = Extract<
  CompareOp,
  "contains" | "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "empty" | "notEmpty"
>
  /** 値の一覧のどれか（`value` は JSON 配列）。条件の入力欄ではなく、値の一覧から作る */
  | "in";

export const OP_LABELS: Record<ListOp, string> = {
  contains: "を含む",
  eq: "と一致",
  ne: "と一致しない",
  gt: "より大きい",
  gte: "以上",
  lt: "より小さい",
  lte: "以下",
  empty: "が空",
  notEmpty: "が空でない",
  in: "のいずれか",
};

const NUMBER_OPS: ListOp[] = ["eq", "ne", "gt", "gte", "lt", "lte", "empty", "notEmpty"];
const TEXT_OPS: ListOp[] = ["contains", "eq", "ne", "empty", "notEmpty"];

/** その型の列で選べる演算子（条件の入力欄に出すもの）。数値型だけ大小で比べられる（比べ方は宣言された型で決める）。 */
export function opsFor(type: AttributeType): ListOp[] {
  return type === "number" ? NUMBER_OPS : TEXT_OPS;
}

/** 値を取らない演算子。 */
export const needsValue = (op: ListOp) => op !== "empty" && op !== "notEmpty";

/** 値を入力ではなく選ばせる列（選択肢が決まっているもの）。 */
export function valueChoices(a: AttributeDef): { value: string; label: string }[] | undefined {
  if (a.type === "boolean")
    return [
      { value: "true", label: "はい" },
      { value: "false", label: "いいえ" },
    ];
  if (a.type === "enum" && a.options?.length)
    return a.options.map((o) => ({ value: o, label: o }));
  return undefined;
}

export type ListFilter = { attribute: string; op: ListOp; value: string };

/** 「空白」を表す値（`in` の値の一覧に入れる）。 */
export const BLANK = "";

/** `in` の値の一覧。壊れていたら undefined（呼ぶ側が problems に挙げる）。 */
export function parseInValues(value: string): string[] | undefined {
  try {
    const v: unknown = JSON.parse(value);
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined;
  } catch {
    return undefined;
  }
}

/** 値の一覧から `in` の絞り込みを作る。 */
export const inFilter = (attribute: string, values: readonly string[]): ListFilter => ({
  attribute,
  op: "in",
  value: JSON.stringify(values),
});

/** その列の、値の一覧による絞り込み（あれば選んでいる値）。 */
export function inValuesOf(q: ListQuery, attribute: string): string[] | undefined {
  const f = q.filters.find((x) => x.attribute === attribute && x.op === "in");
  return f ? parseInValues(f.value) : undefined;
}
export type ListSort = { attribute: string; dir: "asc" | "desc" };
export type ListQuery = {
  sort?: ListSort;
  filters: ListFilter[];
  /** 統計値を出す列。 */
  stat?: string;
};

export const EMPTY_QUERY: ListQuery = { filters: [] };

/** 統計値のパネルの `id`。「統計値」を押したとき、一覧の下のここまでスクロールさせる。 */
export const STATS_ANCHOR = "stats";

/** 並び替えか絞り込みがあるか（無ければ従来の ID 順の一覧と同じ）。 */
export const hasListQuery = (q: ListQuery) => Boolean(q.sort) || q.filters.length > 0;

const rawParams = z.object({
  sort: z.string().optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  f: z.union([z.string(), z.array(z.string())]).optional(),
  stat: z.string().optional(),
});

const OPS = new Set<string>(Object.keys(OP_LABELS));

/**
 * URL の指定を読む。**読めなかったものは黙って捨てず `problems` に挙げる。**
 * 捨てたことが伝わらないと、絞ったつもりの画面が全件を出して、誰も気づかない。
 */
export function parseListQuery(
  raw: unknown,
  def: ObjectDef,
): { query: ListQuery; problems: string[] } {
  const problems: string[] = [];
  const parsed = rawParams.safeParse(raw ?? {});
  if (!parsed.success) return { query: EMPTY_QUERY, problems: ["並び替え・絞り込みの指定を読めませんでした"] };
  const p = parsed.data;
  const attrs = new Map(def.attributes.map((a) => [a.name, a]));
  const query: ListQuery = { filters: [] };

  if (p.sort) {
    if (attrs.has(p.sort)) query.sort = { attribute: p.sort, dir: p.dir ?? "asc" };
    else problems.push(`並び替えの列「${p.sort}」は見つかりません`);
  }
  if (p.stat) {
    if (attrs.has(p.stat)) query.stat = p.stat;
    else problems.push(`統計値の列「${p.stat}」は見つかりません`);
  }
  const fs = p.f === undefined ? [] : Array.isArray(p.f) ? p.f : [p.f];
  for (const token of fs) {
    const i = token.indexOf(":");
    const j = i < 0 ? -1 : token.indexOf(":", i + 1);
    const attribute = i < 0 ? token : token.slice(0, i);
    const op = j < 0 ? "" : token.slice(i + 1, j);
    const value = j < 0 ? "" : token.slice(j + 1);
    const a = attrs.get(attribute);
    if (!a || !OPS.has(op) || (op !== "in" && !opsFor(a.type).includes(op as ListOp))) {
      problems.push(`絞り込み「${token}」は読めませんでした（列か条件が見つかりません）`);
      continue;
    }
    if (op === "in") {
      const vs = parseInValues(value);
      if (!vs || vs.length === 0) {
        problems.push(`絞り込み「${a.label}${OP_LABELS.in}」の値を読めませんでした`);
        continue;
      }
    } else if (needsValue(op as ListOp) && value.trim() === "") {
      problems.push(`絞り込み「${a.label}${OP_LABELS[op as ListOp]}」に値がありません`);
      continue;
    }
    query.filters.push({ attribute, op: op as ListOp, value });
  }
  return { query, problems };
}

/**
 * 指定を URL にする（`rows` は含めない ＝ 指定を変えたら先頭の件数に戻す）。
 * `hash` は、開いたあとにスクロールさせたい場所の id（統計値のパネルは一覧の下にある）。
 */
export function listHref(type: string, q: ListQuery, hash?: string): string {
  const sp = new URLSearchParams({ type });
  if (q.sort) {
    sp.set("sort", q.sort.attribute);
    sp.set("dir", q.sort.dir);
  }
  for (const f of q.filters) sp.append("f", `${f.attribute}:${f.op}:${f.value}`);
  if (q.stat) sp.set("stat", q.stat);
  return `/ontology?${sp.toString()}${hash ? `#${hash}` : ""}`;
}

export const withSort = (q: ListQuery, attribute: string, dir: "asc" | "desc"): ListQuery => ({
  ...q,
  sort: { attribute, dir },
});
export const withoutSort = (q: ListQuery): ListQuery => ({ ...q, sort: undefined });
export const withFilter = (q: ListQuery, f: ListFilter): ListQuery => ({
  ...q,
  filters: [...q.filters, f],
});
export const withoutFilter = (q: ListQuery, index: number): ListQuery => ({
  ...q,
  filters: q.filters.filter((_, i) => i !== index),
});
export const withoutFilters = (q: ListQuery): ListQuery => ({ ...q, filters: [] });
export const withStat = (q: ListQuery, attribute: string | undefined): ListQuery => ({
  ...q,
  stat: attribute,
});

/** 人に見せる 1 行（「氏名 を含む 佐伯」）。 */
export function filterText(f: ListFilter, def: ObjectDef): string {
  const a = def.attributes.find((x) => x.name === f.attribute);
  const label = a?.label ?? f.attribute;
  if (f.op === "in") {
    const vs = parseInValues(f.value) ?? [];
    const shown = vs.slice(0, 3).map((v) => (v === BLANK ? "(空白)" : v));
    const more = vs.length > 3 ? ` ほか ${vs.length - 3} 件` : "";
    return `${label} ${OP_LABELS.in}: ${shown.join(", ")}${more}`;
  }
  const choice = a ? valueChoices(a)?.find((c) => c.value === f.value)?.label : undefined;
  return needsValue(f.op)
    ? `${label} ${OP_LABELS[f.op]} ${choice ?? f.value}`
    : `${label} ${OP_LABELS[f.op]}`;
}
