import type { TileMeasure } from "@/lib/ontology/schema";
import {
  conditionGroupsToSql,
  conditionsToSql,
  type Condition,
  type KindOf,
  type MatchMode,
  type SqlFragment,
} from "@/lib/ontology/filter";

/**
 * ウィジェットの集計を SQL に組み立てる（純関数・副作用なし）。
 *
 * これまでは対象インスタンスを全件 JS へ運んでから絞り込み・集計していた。
 * 100万件で 1.4 秒かかり、件数に比例して伸びる。DuckDB は JSON をそのまま
 * 問い合わせられるので、**保存形式を変えずに** 集計だけ DB 側へ移す（実測 27倍）。
 *
 * 意味は lib/dashboard/compute.ts の JS 実装と一対一に保つこと。
 * 画面の数字が変わってしまえば速さに意味はない。
 */

/** 属性名に使えない文字（JSON パスを壊す）。定義上は英数スネークだが念のため守る。 */
function assertSafeAttribute(name: string): void {
  if (name.includes('"') || name.includes("\\"))
    throw new Error(`属性名に使えない文字が含まれています: ${name}`);
}

/** 属性値を取り出す式。attrs は JSON 文字列なので、そのまま問い合わせる。 */
export function attrExpr(name: string): string {
  assertSafeAttribute(name);
  return `json_extract_string(attrs, '$."${name.replace(/'/g, "''")}"')`;
}

/** 文字列として読む（未設定は空文字）。JS の String(v ?? "") と同じ。 */
export const textExpr = (name: string) => `coalesce(${attrExpr(name)}, '')`;

/**
 * 数値として読む。桁区切りを外し、読めなければ 0。
 * JS の num()（Number(String(v ?? "").replace(/,/g,"")) 、非有限は 0）と同じ規則。
 */
export const numExpr = (name: string) =>
  `coalesce(try_cast(replace(${attrExpr(name)}, ',', '') as double), 0)`;

/**
 * 集計式。件数は count(*)、それ以外は属性の数値集計。対象が空なら 0。
 * 平均は JS の Math.round と揃える（floor(x+0.5)。SQL の round は半数の扱いが違う）。
 */
export function measureExpr(m: TileMeasure | undefined): string {
  const fn = m?.fn ?? "count";
  if (fn === "count" || !m?.attribute) return "count(*)";
  const v = numExpr(m.attribute);
  switch (fn) {
    case "sum":
      return `coalesce(sum(${v}), 0)`;
    case "avg":
      return `coalesce(floor(avg(${v}) + 0.5), 0)`;
    case "min":
      return `coalesce(min(${v}), 0)`;
    case "max":
      return `coalesce(max(${v}), 0)`;
    default:
      return "count(*)";
  }
}

/**
 * 並び替えの式。
 * 数値属性は数値として、それ以外は日本語の並び（collate ja）で比べる。
 * collate ja は JS の localeCompare('ja') と一致することを実測で確認している
 * （a Z あ ア さ ざ ん 亜）。ここがずれると表に出る行そのものが変わる。
 */
export function orderExpr(attribute: string, numeric: boolean): string {
  return numeric ? numExpr(attribute) : `${textExpr(attribute)} collate ja`;
}

/**
 * 型の指定と絞り込みをまとめた WHERE 句（type が $1、条件は $2 以降）。
 * `kindOf` は属性の型から比べ方を引く（渡さないと値から推し量る＝型の指定より弱い）。
 */
/**
 * `required` は **必ず and で足す**（アクセス権の行の条件）。
 *
 * ウィジェット側の条件に混ぜてはいけない ―― そちらは「どれかに当てはまる（any）」
 * にできるので、混ぜると権限の条件まで or の片側になり、見えてはいけない行が出る。
 */
export function whereOf(
  filters: readonly Condition[],
  match: MatchMode = "all",
  kindOf?: KindOf,
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const cond = conditionsToSql(filters, attrExpr, 1, match, kindOf);
  if (!required) return { sql: `type = $1 and (${cond.sql})`, params: cond.params };
  const req = conditionGroupsToSql(required, attrExpr, 1 + cond.params.length, kindOf);
  return {
    sql: `type = $1 and (${cond.sql}) and (${req.sql})`,
    params: [...cond.params, ...req.params],
  };
}

/** 集計値ひとつ（KPI カード、表の合計行）。 */
export function measureSql(
  type: string,
  filters: readonly Condition[],
  measure: TileMeasure | undefined,
  match: MatchMode = "all",
  kindOf?: KindOf,
  /** アクセス権の行の条件。必ず and で足される。 */
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const w = whereOf(filters, match, kindOf, required);
  return {
    sql: `select ${measureExpr(measure)} as v from objects where ${w.sql}`,
    params: [type, ...w.params],
  };
}

/**
 * 表の行。
 * 並び替え未指定なら ID 順（従来の getObjects と同じ）。指定時も同順位は ID で決める
 * ―― JS の sort は安定なので、同じ値が並んだときの順番を合わせるため。
 */
export function tableSql(
  type: string,
  filters: readonly Condition[],
  columns: readonly string[],
  /** 並び替えのキー。先に書いたものが優先（「区分順、その中で科目コード順」）。 */
  sort: readonly { attribute: string; order: "asc" | "desc"; numeric?: boolean }[],
  limit: number,
  match: MatchMode = "all",
  kindOf?: KindOf,
  /** アクセス権の行の条件。必ず and で足される。 */
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const w = whereOf(filters, match, kindOf, required);
  const cols = columns.map((c) => `${textExpr(c)} as ${`"${c.replace(/"/g, '""')}"`}`);
  const order = sort.length
    ? sort
        .map(
          (s) =>
            `${orderExpr(s.attribute, s.numeric ?? false)} ${s.order === "desc" ? "desc" : "asc"}`,
        )
        .concat("id")
        .join(", ")
    : "id";
  return {
    sql:
      `select id as __id${cols.length ? ", " + cols.join(", ") : ""} ` +
      `from objects where ${w.sql} order by ${order} limit ${Number(limit)}`,
    params: [type, ...w.params],
  };
}

/**
 * グラフ用のグループ別集計。
 * 値が空のものは「(未設定)」に寄せる（従来と同じ）。並びは値順の指定が無ければ
 * キーの昇順（JS も order に関わらず昇順で並べていた）。
 */
export function groupSql(
  type: string,
  filters: readonly Condition[],
  groupBy: string,
  measure: TileMeasure | undefined,
  byValue: { order: "asc" | "desc" } | undefined,
  match: MatchMode = "all",
  kindOf?: KindOf,
  /** アクセス権の行の条件。必ず and で足される。 */
  required?: readonly (readonly Condition[])[],
): SqlFragment {
  const w = whereOf(filters, match, kindOf, required);
  const key = `case when ${textExpr(groupBy)} = '' then '(未設定)' else ${attrExpr(groupBy)} end`;
  const order = byValue ? `v ${byValue.order === "desc" ? "desc" : "asc"}` : "k collate ja asc";
  return {
    sql:
      `select ${key} as k, ${measureExpr(measure)} as v ` +
      `from objects where ${w.sql} group by k order by ${order}`,
    params: [type, ...w.params],
  };
}
