/**
 * 属性の突き合わせ（純関数）。
 *
 * 業務アプリの絞り込みと、データの妥当性検証の両方がこれを使う。
 * 同じ「gt / lte / contains」が場所によって違う意味になると、
 * 画面で見えている件数と検証の件数が食い違って誰も信用できなくなる。
 */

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
 * 大小比較。両方が数値として読めるなら数値で、そうでなければ文字列で比べる。
 * 日付（2026-08-31）は文字列比較で前後関係が正しく出るので、期間の判定に使える。
 */
export function cmp(a: unknown, b: unknown): number {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  const na = Number(sa.replace(/,/g, ""));
  const nb = Number(sb.replace(/,/g, ""));
  if (sa !== "" && sb !== "" && Number.isFinite(na) && Number.isFinite(nb))
    return na === nb ? 0 : na < nb ? -1 : 1;
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

/** 1 つの条件を判定する。 */
export function compare(op: CompareOp, raw: unknown, value: unknown): boolean {
  const s = String(raw ?? "");
  switch (op) {
    case "ne":
      return cmp(raw, value) !== 0;
    case "contains":
      return s.includes(String(value ?? ""));
    case "includes":
      // 複数値のセルに、その値が **1 つの値として** 入っているか。
      // contains で代用すると「中央」が「中央区」に当たる ――
      // 複数選択の絞り込みは、それでは誰も気づかないまま件数がずれる
      return multiValues(s).includes(String(value ?? "").trim());
    case "gt":
      return cmp(raw, value) > 0;
    case "lt":
      return cmp(raw, value) < 0;
    case "gte":
      return cmp(raw, value) >= 0;
    case "lte":
      return cmp(raw, value) <= 0;
    case "empty":
      return s.trim() === "";
    case "notEmpty":
      return s.trim() !== "";
    default:
      // 一致も cmp で判定する（大小比較と同じ尺度）。文字列のままだと、計算列の 0 が
      // "0.0" と出て eq "0" に当たらない一方、gte "0" には当たる ―― 同じ列を同じ値で
      // 絞ったのに演算子で結果が変わり、画面の件数が静かにずれる。
      // 副作用として "007" と "7" は等しくなる（大小比較は以前からそう扱っている）。
      return cmp(raw, value) === 0;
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
function matchesOne(attrs: Record<string, unknown>, c: Condition): boolean {
  return compare(
    c.op ?? "eq",
    attrs[c.attribute],
    c.valueAttribute ? attrs[c.valueAttribute] : (c.value ?? ""),
  );
}

/** 条件に当てはまるか。条件が空なら真（絞り込み無し）。 */
export function matches(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
  match: MatchMode = "all",
): boolean {
  if (conditions.length === 0) return true;
  return match === "any"
    ? conditions.some((c) => matchesOne(attrs, c))
    : conditions.every((c) => matchesOne(attrs, c));
}

/** すべての条件に当てはまるか（AND）。条件が空なら真。 */
export function matchesAll(
  attrs: Record<string, unknown>,
  conditions: readonly Condition[],
): boolean {
  return matches(attrs, conditions, "all");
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

/** 両方が数値として読めるなら数値で、そうでなければ文字列で比べる（= cmp）。 */
function cmpSql(l: string, r: string, op: "<" | ">" | "<=" | ">=" | "=" | "<>"): string {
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
export function compareSql(left: string, right: string, op: CompareOp): string {
  switch (op) {
    case "empty":
      return `trim(${asStr(left)}) = ''`;
    case "notEmpty":
      return `trim(${asStr(left)}) <> ''`;
    case "ne":
      return cmpSql(left, right, "<>");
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
      return cmpSql(left, right, ">");
    case "lt":
      return cmpSql(left, right, "<");
    case "gte":
      return cmpSql(left, right, ">=");
    case "lte":
      return cmpSql(left, right, "<=");
    default:
      return cmpSql(left, right, "=");
  }
}

/**
 * 条件列を SQL の真偽式に翻訳する（条件が空なら true）。
 * 列名は quote で引用し、値は $(offset+1) から順のパラメータにする＝SQL に値を埋め込まない。
 */
export function conditionsToSql(
  conditions: readonly Condition[],
  quote: (column: string) => string,
  offset = 0,
  match: MatchMode = "all",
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
    return compareSql(l, r, op);
  });
  if (parts.length === 0) return { sql: "true", params };
  const joined = parts.map((p) => `(${p})`).join(match === "any" ? " or " : " and ");
  return { sql: joined, params };
}
