import type { ObjectDef } from "@/lib/ontology/schema";
import {
  asNum,
  compareSql,
  kindLookup,
  type Condition,
  type SqlFragment,
} from "@/lib/ontology/filter";
import { attrExpr, textExpr, whereOf } from "@/lib/dashboard/sql";
import { BLANK, parseInValues, type ListFilter, type ListQuery } from "@/lib/ontology/list-query";
import type { BucketPlan } from "@/lib/ontology/list-buckets";

/**
 * オントロジーの一覧の SQL（純関数・副作用なし）。
 *
 * 絞り込み・行の権限の組み立ては、業務アプリ（lib/dashboard/sql.ts）と同じものを使う。
 * **行の権限（`required`）は必ず and で足される** ―― 利用者が付けた絞り込みに混ぜると、
 * 権限の条件まで or の片側になる。比べ方は属性の宣言された型で決める（filter.ts）。
 */

type Required = readonly (readonly Condition[])[] | undefined;

/** 値の一覧（`in`）以外の絞り込み。これは filter.ts の条件にそのまま翻訳できる。 */
const toConditions = (fs: readonly ListFilter[]): Condition[] =>
  fs.flatMap((f) =>
    f.op === "in" ? [] : [{ attribute: f.attribute, op: f.op, value: f.value }],
  );

/**
 * 値の一覧のどれか、の絞り込み。**1 つずつの一致（eq）の or** ―― 一致の比べ方
 * （数値型は 007 = 7、文字型は 007 ≠ 7）は、条件の入力欄の「と一致」と同じ `compareSql` を通す。
 * 空の文字列は「空白の行」（未入力・空文字）に当てる。
 * `first` は、すでに使ったパラメータの数（$1 は型なので、次は $(first + 2)）。
 */
function inSql(def: ObjectDef, fs: readonly ListFilter[], first: number): SqlFragment {
  const kindOf = kindLookup(def.attributes);
  const params: string[] = [];
  const parts = fs
    .filter((f) => f.op === "in")
    .map((f) => {
      const left = attrExpr(f.attribute);
      const terms = (parseInValues(f.value) ?? []).map((v) => {
        if (v === BLANK) return compareSql(left, "", "empty");
        params.push(v);
        return compareSql(left, `$${first + params.length + 1}`, "eq", kindOf(f.attribute));
      });
      // 値が空の一覧は何にも当てはまらない（読めない指定は parseListQuery が先に挙げている）
      return `(${terms.length > 0 ? terms.join(" or ") : "false"})`;
    });
  return { sql: parts.length > 0 ? parts.join(" and ") : "true", params };
}

/** 行の絞り込み（型は $1）。 */
function where(def: ObjectDef, filters: readonly ListFilter[], required: Required) {
  const base = whereOf(toConditions(filters), "all", kindLookup(def.attributes), required);
  const inn = inSql(def, filters, base.params.length);
  if (inn.params.length === 0 && inn.sql === "true") return base;
  return { sql: `${base.sql} and (${inn.sql})`, params: [...base.params, ...inn.params] };
}

/**
 * 並び順。**空の値は、昇順でも降順でも最後に置く。** 空を 0 や空文字として並べると、
 * 降順の先頭に「値のない行」が来て、いちばん大きい値が見えない。
 * 同じ値の行は ID 順（JS の安定ソートと同じく、同順位の並びを毎回同じにする）。
 */
function orderOf(def: ObjectDef, sort: ListQuery["sort"]): string {
  if (!sort) return "id";
  const attr = def.attributes.find((a) => a.name === sort.attribute);
  const dir = sort.dir === "desc" ? "desc" : "asc";
  const e = attrExpr(sort.attribute);
  if (attr?.type === "number") return `${asNum(e)} ${dir} nulls last, id`;
  return `(trim(${textExpr(sort.attribute)}) = '') asc, ${textExpr(sort.attribute)} collate ja ${dir}, id`;
}

/** 表示する行（先頭から `limit` 件）。 */
export function listRowsSql(
  type: string,
  def: ObjectDef,
  q: ListQuery,
  required: Required,
  limit: number,
): SqlFragment {
  const w = where(def, q.filters, required);
  return {
    sql:
      `select id, attrs from objects where ${w.sql} ` +
      `order by ${orderOf(def, q.sort)} limit ${Number(limit)}`,
    params: [type, ...w.params],
  };
}

/** 絞り込みに当てはまる件数（`filters` を空にすれば、見える行の総数）。 */
export function listCountSql(
  type: string,
  def: ObjectDef,
  filters: readonly ListFilter[],
  required: Required,
): SqlFragment {
  const w = where(def, filters, required);
  return { sql: `select count(*) as v from objects where ${w.sql}`, params: [type, ...w.params] };
}

/** 統計値の問い合わせ（1 行）。数値型は読める値だけで集計し、読めない件数も数える。 */
export function statsSql(
  type: string,
  def: ObjectDef,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
): SqlFragment {
  const w = where(def, filters, required);
  const attr = def.attributes.find((a) => a.name === attribute);
  const v = textExpr(attribute);
  const filled = `trim(${v}) <> ''`;
  const cols = [
    "count(*) as n",
    `count_if(${filled}) as filled`,
    `count(distinct nullif(trim(${v}), '')) as kinds`,
  ];
  if (attr?.type === "number") {
    const num = asNum(attrExpr(attribute));
    cols.push(
      `count(${num}) as readable`,
      `sum(${num}) as sum`,
      `avg(${num}) as avg`,
      `min(${num}) as min`,
      `max(${num}) as max`,
      `median(${num}) as median`,
      // 全部が整数か（区間の切り方を決める）。読めない値は無視される
      `coalesce(bool_and(${num} = floor(${num})), true) as all_int`,
    );
  } else if (attr?.type === "date") {
    cols.push(`min(nullif(trim(${v}), '')) as min`, `max(nullif(trim(${v}), '')) as max`);
  }
  return {
    sql: `select ${cols.join(", ")} from objects where ${w.sql}`,
    params: [type, ...w.params],
  };
}

/**
 * 数値の列の区間ごとの件数（ヒストグラム）。区間の番号は `floor((値 - 最小) / 幅)`、
 * 最後の区間は最大値を含む（`list-buckets.ts` の `bucketSeries` と対）。
 * 最小・幅は JS で計算した有限の数だけを埋める（利用者の入力ではない）。
 */
export function numericBucketsSql(
  type: string,
  def: ObjectDef,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
  plan: BucketPlan,
): SqlFragment {
  const w = where(def, filters, required);
  const num = asNum(attrExpr(attribute));
  const lit = (v: number) => {
    if (!Number.isFinite(v)) throw new Error("区間の計算に失敗しました");
    return String(v);
  };
  return {
    sql:
      `select least(cast(floor((${num} - ${lit(plan.min)}) / ${lit(plan.step)}) as integer), ${plan.n - 1}) as b, ` +
      `count(*) as v from objects where ${w.sql} and ${num} is not null group by b order by b`,
    params: [type, ...w.params],
  };
}

/** 日付の列の年代ごとの件数（1930 年代、1940 年代…）。日付として読めない値は数えない。 */
export function dateDecadesSql(
  type: string,
  def: ObjectDef,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
): SqlFragment {
  const w = where(def, filters, required);
  const v = `trim(${textExpr(attribute)})`;
  return {
    sql:
      `select substr(${v}, 1, 3) || '0年代' as k, count(*) as v from objects ` +
      `where ${w.sql} and regexp_matches(${v}, '^[0-9]{4}') group by k order by k`,
    params: [type, ...w.params],
  };
}

/** 多い値の上位（数値以外の列で出す。数値は合計・平均のほうが意味がある）。 */
export function topValuesSql(
  type: string,
  def: ObjectDef,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
  limit = 10,
): SqlFragment {
  const w = where(def, filters, required);
  const v = `trim(${textExpr(attribute)})`;
  return {
    sql:
      `select ${v} as k, count(*) as v from objects where ${w.sql} and ${v} <> '' ` +
      `group by k order by v desc, k limit ${Number(limit)}`,
    params: [type, ...w.params],
  };
}

/**
 * ある列の「値の一覧」（表計算のフィルターの選択肢）。値ごとの件数つき、空白は ""。
 *
 * - `filters` は、**この列の値の一覧による絞り込みを除いた** いまの絞り込み
 *   （表計算と同じで、ほかの列で絞ったあとの値だけが並ぶ。自分の列の絞り込みを残すと
 *   一度外した値が選択肢から消えて、戻せなくなる）
 * - `search` は選択肢を絞る文字（部分一致）。大きい列でも一覧が膨らまない
 * - 並びは呼ぶ側が決める（数値は数として、文字は読み順にしたいので）。ここでは件数の多い順に
 *   `limit + 1` 件まで取り、あふれたかを呼ぶ側が見分けられるようにする
 */
export function columnValuesSql(
  type: string,
  def: ObjectDef,
  attribute: string,
  filters: readonly ListFilter[],
  required: Required,
  search: string,
  limit: number,
): SqlFragment {
  const w = where(def, filters, required);
  const v = `trim(${textExpr(attribute)})`;
  const params = [type, ...w.params];
  let match = "";
  if (search.trim() !== "") {
    params.push(search.trim());
    match = ` and contains(${v}, $${params.length})`;
  }
  return {
    sql:
      `select ${v} as k, count(*) as v from objects where ${w.sql}${match} ` +
      `group by k order by v desc, k limit ${Number(limit) + 1}`,
    params,
  };
}
