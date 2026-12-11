/**
 * 属性の突き合わせ（純関数）。
 *
 * 業務アプリの絞り込みと、データの妥当性検証の両方がこれを使う。
 * 同じ「gt / lte / contains」が場所によって違う意味になると、
 * 画面で見えている件数と検証の件数が食い違って誰も信用できなくなる。
 */

import type { AttributeType } from "@/lib/ontology/schema";

export type CompareOp =
  | "eq"
  | "ne"
  | "contains"
  | "includes"
  | "gt"
  | "lt"
  | "gte"
  | "lte"
  | "empty"
  | "notEmpty";

/**
 * 1 つのセルに複数の値を入れるときの区切り。
 *
 * 複数選択の回答のように、1 件に対して値が複数ある場合に使う。
 * 列を増やさないのは、選択肢が増えるたびに列が増える形にしないため
 * （属性を物理カラムにしない、という土台の方針と同じ）。
 *
 * 区切りを `;` にしたのは、業務データに出にくく、読めるから。
 * **選択肢の値にこの文字を使ってはいけない**（保存時に弾く）。
 */
export const MULTI_SEP = ";";

/** 複数値のセルを値の配列にする（空は除く）。 */
export function multiValues(raw: unknown): string[] {
  return String(raw ?? "")
    .split(MULTI_SEP)
    .map((v) => v.trim())
    .filter((v) => v !== "");
}

/**
 * 値をどう読んで比べるか。
 *
 * **値の見た目ではなく、宣言された型で決める。** 見た目で推し量ると
 * 「007」と「7」が同じ列の中で等しくなったり等しくならなかったりして、
 * 画面の件数が行の中身に左右される ―― 誰も再現できない食い違いになる。
 *
 * - `number`: 数値として比べる。`007` と `7`、`0.0` と `0` は等しい。
 * - `text`: 文字列として比べる。`007` と `7` は別の値。日付（2026-08-31）も
 *   文字列で前後関係が正しく出るのでこちら。
 */
export type CompareKind = "number" | "text";

/** 属性・列の名前から比べ方を引く。分からない名前には undefined を返してよい。 */
export type KindOf = (attribute: string) => CompareKind | undefined;

/** 属性・列の型から比べ方を決める。**数値型だけが数値**で、ほかは文字列。 */
export function kindOfType(type: AttributeType | undefined): CompareKind | undefined {
  if (type === undefined) return undefined;
  return type === "number" ? "number" : "text";
}

/**
 * `{ name, type }` の並びから引き当てを作る。
 * オブジェクトの属性（ObjectDef.attributes）とデータセットの列（DatasetColumn）は
 * 同じ形なので、両方がこの 1 つを使う。
 */
export function kindLookup(
  typed: readonly { name: string; type: AttributeType }[],
): KindOf {
  const m = new Map(typed.map((t) => [t.name, kindOfType(t.type)]));
  return (attribute) => m.get(attribute);
}

/**
 * 大小比較。
 *
 * `kind` が分かっていればそれに従う。分からないとき（計算式の場合分けなど、
 * 列の型を持っていない場所）だけ「両方が数値として読めるなら数値」と推し量る。
 * 数値型のはずの列に数字でない値が入っていたら文字列で比べる ――
 * NaN どうしの比較で順序が崩れるより、読める形で比べたほうが扱える。
 */
export function cmp(a: unknown, b: unknown, kind?: CompareKind): number {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (kind !== "text") {
    const na = Number(sa.replace(/,/g, ""));
    const nb = Number(sb.replace(/,/g, ""));
    if (sa !== "" && sb !== "" && Number.isFinite(na) && Number.isFinite(nb))
      return na === nb ? 0 : na < nb ? -1 : 1;
  }
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

/** 1 つの条件を判定する。`kind` は列の型から決める（省略時は値から推し量る）。 */
export function compare(
  op: CompareOp,
  raw: unknown,
  value: unknown,
  kind?: CompareKind,
): boolean {
  const s = String(raw ?? "");
  switch (op) {
    case "ne":
      return cmp(raw, value, kind) !== 0;
    case "contains":
      return s.includes(String(value ?? ""));
    case "includes":
      // 複数値のセルに、その値が **1 つの値として** 入っているか。
      // contains で代用すると「中央」が「中央区」に当たる ――
      // 複数選択の絞り込みは、それでは誰も気づかないまま件数がずれる
      return multiValues(s).includes(String(value ?? "").trim());
    case "gt":
      return cmp(raw, value, kind) > 0;
    case "lt":
      return cmp(raw, value, kind) < 0;
    case "gte":
      return cmp(raw, value, kind) >= 0;
    case "lte":
      return cmp(raw, value, kind) <= 0;
    case "empty":
      return s.trim() === "";
    case "notEmpty":
      return s.trim() !== "";
    default:
      // 一致も cmp で判定する（大小比較と同じ尺度）。文字列のままだと、計算列の 0 が
      // "0.0" と出て eq "0" に当たらない一方、gte "0" には当たる ―― 同じ列を同じ値で
      // 絞ったのに演算子で結果が変わり、画面の件数が静かにずれる。
      // 数値型なら 007 = 7、文字型なら 007 ≠ 7。どちらになるかは型が決める。
      return cmp(raw, value, kind) === 0;
  }
}

/** 条件 1 つ分の宣言。値は定数でも、別の属性でもよい（納期 < 受注日 のような整合性）。 */
export type Condition = {
  attribute: string;
  op?: CompareOp;
  value?: string;
  valueAttribute?: string;
};

/**
 * 条件のつなぎ方。既定は all（すべてに当てはまる）。
 *
 * OR が無いと「A または B」を出すのにアプリやルールを 2 つ作るしかない。
 * ただし AND と OR を混ぜると括弧の解釈が人によって割れるので、
 * まとまり全体でどちらか一方に決める（表計算の絞り込みと同じ）。
 */
export type MatchMode = "all" | "any";

/** 条件 1 つを、その属性の値で判定する。 */
function matchesOne(
  attrs: Record<string, unknown>,
  c: Condition,
  kindOf?: KindOf,
): boolean {
  return compare(
    c.op ?? "eq",
    attrs[c.attribute],
    c.valueAttribute ? attrs[c.valueAttribute] : (c.value ?? ""),
    kindOf?.(c.attribute),
  );
}

/**
 * 条件に当てはまるか。条件が空なら真（絞り込み無し）。
 * `kindOf` を渡すと、比べ方を属性の型で決める（kindLookup で作る）。
 */
export function matches(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
  match: MatchMode = "all",
  kindOf?: KindOf,
): boolean {
  if (conditions.length === 0) return true;
  return match === "any"
    ? conditions.some((c) => matchesOne(attrs, c, kindOf))
    : conditions.every((c) => matchesOne(attrs, c, kindOf));
}

/** すべての条件に当てはまるか（AND）。条件が空なら真。 */
export function matchesAll(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
  kindOf?: KindOf,
): boolean {
  return matches(attrs, conditions, "all", kindOf);
}

/* ── SQL への翻訳 ──────────────────────────────────────────────
 * 同じ条件を、オブジェクト（JS）だけでなくデータセット（SQL）でも評価できるようにする。
 * データセットは大きくなるので、全行を読んでから matchesAll で絞ると破綻する。
 *
 * 上の compare / cmp と意味がずれると「画面に出る件数」と「実際に取れる行」が
 * 食い違って誰も信用できなくなる。**必ず対で直すこと。**
 */

export type SqlFragment = { sql: string; params: string[] };

/**
 * 比較のたびに値を読み替える（cmp と同じ規則）。
 *
 * 取込データの列は VARCHAR 保持だが、派生データセットには計算結果の数値列もある。
 * 文字列前提のまま trim() に渡すと DuckDB が型で弾くので、まず文字列に揃える
 * （varchar → varchar のキャストは実質ただの通過）。
 */
const asText = (e: string) => `cast(${e} as varchar)`;
export const asNum = (e: string) =>
  `try_cast(replace(trim(${asText(e)}), ',', '') as double)`;
export const asStr = (e: string) => `coalesce(${asText(e)}, '')`;

/** cmp と同じ規則を SQL で。kind が text なら文字列、それ以外は cmp と同じ。 */
function cmpSql(
  l: string,
  r: string,
  op: "<" | ">" | "<=" | ">=" | "=" | "<>",
  kind?: CompareKind,
): string {
  if (kind === "text") return `trim(${asStr(l)}) ${op} trim(${asStr(r)})`;
  return (
    `case when ${asNum(l)} is not null and ${asNum(r)} is not null` +
    ` then ${asNum(l)} ${op} ${asNum(r)}` +
    ` else trim(${asStr(l)}) ${op} trim(${asStr(r)}) end`
  );
}

/**
 * 比較 1 つを SQL の真偽式にする。左右はすでに SQL 式になっているもの
 * （引用済みの列名でも、計算式でもよい）。
 *
 * **compare() と対で直すこと。** 意味がずれると、画面に出る件数と実際に取れる行が
 * 食い違って誰も信用できなくなる。計算列の場合分けもこれを通す（＝定義は 1 か所）。
 */
export function compareSql(
  left: string,
  right: string,
  op: CompareOp,
  kind?: CompareKind,
): string {
  switch (op) {
    case "empty":
      return `trim(${asStr(left)}) = ''`;
    case "notEmpty":
      return `trim(${asStr(left)}) <> ''`;
    case "ne":
      return cmpSql(left, right, "<>", kind);
    case "contains":
      return `contains(${asStr(left)}, ${asStr(right)})`;
    case "includes":
      // 両端に区切りを足してから探す。こうすると「;中央;」は当たり、
      // 「;中央区;」には当たらない（JS 側の multiValues と同じ意味）
      return (
        `contains('${MULTI_SEP}' || trim(${asStr(left)}) || '${MULTI_SEP}', ` +
        `'${MULTI_SEP}' || trim(${asStr(right)}) || '${MULTI_SEP}')`
      );
    case "gt":
      return cmpSql(left, right, ">", kind);
    case "lt":
      return cmpSql(left, right, "<", kind);
    case "gte":
      return cmpSql(left, right, ">=", kind);
    case "lte":
      return cmpSql(left, right, "<=", kind);
    default:
      return cmpSql(left, right, "=", kind);
  }
}

/**
 * 条件列を SQL の真偽式に翻訳する（条件が空なら true）。
 * 列名は quote で引用し、値は $(offset+1) から順のパラメータにする＝SQL に値を埋め込まない。
 */
/**
 * 条件のまとまりを **まとまり同士は or、まとまりの中は and** で組む。
 *
 * 行の見える範囲を複数の業務から配るときに要る ―― 2 つの業務が同じ型に
 * 別々の条件を付けていたら、どちらかに当てはまる行が見える。
 * 空（まとまりが 0 個）は **false**。`conditionsToSql` の空＝true とは逆で、
 * 「配られていない」を「全部見える」にしないため。
 */
export function conditionGroupsToSql(
  groups: readonly (readonly Condition[])[],
  quote: (column: string) => string,
  offset = 0,
  kindOf?: KindOf,
): SqlFragment {
  if (groups.length === 0) return { sql: "false", params: [] };
  const params: string[] = [];
  const parts = groups.map((g) => {
    const frag = conditionsToSql(g, quote, offset + params.length, "all", kindOf);
    params.push(...frag.params);
    return `(${frag.sql})`;
  });
  return { sql: parts.join(" or "), params };
}

/** `conditionGroupsToSql` と同じ判定を JS で。空は false。 */
export function matchesGroups(
  attrs: Record<string, unknown>,
  groups: readonly (readonly Condition[])[],
  kindOf?: KindOf,
): boolean {
  return groups.some((g) => matchesAll(attrs, g, kindOf));
}

export function conditionsToSql(
  conditions: readonly Condition[],
  quote: (column: string) => string,
  offset = 0,
  match: MatchMode = "all",
  kindOf?: KindOf,
): SqlFragment {
  const params: string[] = [];
  /** 比較の右辺。別列との比較でなければパラメータを 1 つ使う。 */
  const rightOf = (c: Condition): string => {
    if (c.valueAttribute) return quote(c.valueAttribute);
    params.push(c.value ?? "");
    return `$${offset + params.length}`;
  };

  const parts = conditions.map((c) => {
    const op = c.op ?? "eq";
    const l = quote(c.attribute);
    // 値を見ない演算子はパラメータを使わない（番号がずれる）
    const r = op === "empty" || op === "notEmpty" ? "" : rightOf(c);
    return compareSql(l, r, op, kindOf?.(c.attribute));
  });
  if (parts.length === 0) return { sql: "true", params };
  const joined = parts.map((p) => `(${p})`).join(match === "any" ? " or " : " and ");
  return { sql: joined, params };
}
