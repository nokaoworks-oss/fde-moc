/**
 * 取り込むファイルの列を、既存データセットの列に対応づける（純粋関数）。
 *
 * これまでは「並び順」で割り当てていた。列が 1 本増えた／並びが変わっただけで、
 * 金額が摘要の欄に入るような取り違えが **エラーも出さずに** 起きる。
 * 会計ソフトの書き出しは設定で列が増減するので、これは起こる前提の事故だった。
 *
 * ここでの方針:
 *  - まず **列名で** 対応づける（表記ゆれは吸収する）。
 *  - 名前で埋まらない列があれば **黙って順番に倒さない**。呼び出し側へ差異を返し、
 *    人に決めてもらう（取込は「合わせにいく」のではなく「食い違いを見せる」）。
 *
 * 表記ゆれの吸収は NFKC 正規化＋空白除去＋小文字化まで。
 * 「金 額」と「金額」、「ＩＤ」と「id」は同じとみなすが、意味の推測はしない。
 */

/** 対応づけの 1 行。from が null なら「この列に入れる値が無い」。 */
export type ColumnPair = { column: string; from: string | null };

export type ColumnMatch = {
  pairs: ColumnPair[];
  /** 取込ファイルに見つからなかったデータセットの列。 */
  missing: string[];
  /** 取込ファイルにあるが、どの列にも使われない列。 */
  extra: string[];
};

/** 表記ゆれを畳んだ比較用の名前。 */
export function normalizeName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

/**
 * データセットの列（target）に、ファイルの列（source）を名前で割り当てる。
 * 同じ正規化名がファイル側に複数あるときは先に現れたほうを使う（決定的にする）。
 */
export function matchColumns(target: string[], source: string[]): ColumnMatch {
  const bySource = new Map<string, string>();
  for (const s of source) {
    const k = normalizeName(s);
    if (!bySource.has(k)) bySource.set(k, s);
  }
  const used = new Set<string>();
  const pairs: ColumnPair[] = target.map((column) => {
    const from = bySource.get(normalizeName(column)) ?? null;
    if (from) used.add(from);
    return { column, from };
  });
  return {
    pairs,
    missing: pairs.filter((p) => p.from === null).map((p) => p.column),
    extra: source.filter((s) => !used.has(s)),
  };
}

/**
 * 人が指定した対応（データセット列 → ファイル列）を ColumnMatch に畳み込む。
 * 空文字・未知のファイル列は「対応なし」として扱う（存在しない列を読ませない）。
 */
export function applyOverrides(
  match: ColumnMatch,
  source: string[],
  overrides: Record<string, string>,
): ColumnMatch {
  const known = new Set(source);
  const pairs = match.pairs.map((p) => {
    if (!(p.column in overrides)) return p;
    const v = overrides[p.column];
    return { column: p.column, from: v && known.has(v) ? v : null };
  });
  const used = new Set(pairs.map((p) => p.from).filter((v): v is string => v !== null));
  return {
    pairs,
    missing: pairs.filter((p) => p.from === null).map((p) => p.column),
    extra: source.filter((s) => !used.has(s)),
  };
}

/** 対応づけに従って行を組み替える。対応が無い列は空文字（値を捏造しない）。 */
export function applyMapping(
  rows: Record<string, unknown>[],
  pairs: ColumnPair[],
): Record<string, unknown>[] {
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const p of pairs) o[p.column] = p.from === null ? "" : (r[p.from] ?? "");
    return o;
  });
}

/** 食い違いを人が読める一文にする（API のエラー本文と CI で共用）。 */
export function describeMismatch(match: ColumnMatch): string {
  const parts: string[] = [];
  if (match.missing.length)
    parts.push(`取込ファイルに「${match.missing.join("」「")}」の列がありません`);
  if (match.extra.length)
    parts.push(`使われない列があります: 「${match.extra.join("」「")}」`);
  return parts.join("。");
}

/**
 * 行に、データセットに無い列が混じっていないか（純粋関数）。混じっていれば名前を返す。
 *
 * 取り込みと同じ構えで、**黙って捨てずに食い違いを見せる**。
 * 以前は定義に無い列を付けて行を足しても 200 が返り、その列は警告もなく消えていた。
 * 列名の綴り違いに気づけず、入れたはずの値が無いまま業務が進む。
 *
 * `__rowid` のような内部の列は、読んだ行をそのまま送り返す使い方があるので数えない。
 */
export function unknownColumns(known: string[], rows: Record<string, unknown>[]): string[] {
  const ok = new Set(known);
  const out: string[] = [];
  for (const r of rows)
    for (const k of Object.keys(r))
      if (!k.startsWith("__") && !ok.has(k) && !out.includes(k)) out.push(k);
  return out;
}

/* ── 2 回目以降の取り込み: 確定したスキーマとの突き合わせ ──────────────────
 * 列の型は最初の取り込みで人が確定させる。以降の更新は、入ってくる値が
 * その型に収まるかを確かめる ―― 物理は VARCHAR なので、収まらない値でも
 * **エラーを出さずに入る**。型だけが「数値」と言い続け、中身は文字列になる。
 */

/** 確定した型に収まらない値があった列。 */
export type TypeViolation = {
  column: string;
  /** 確定している型。 */
  expected: string;
  /** 収まらない値の件数。 */
  count: number;
  /** 実際の値（最大 3 件）。値は作らない。 */
  examples: string[];
};

const VIOLATION_EXAMPLES = 3;

/** その型として読める値か。SQL の try_cast と同じ意味になるように保つ。 */
function fitsType(value: string, type: string): boolean {
  switch (type) {
    case "number":
      return /^-?\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value));
    case "boolean":
      return /^(true|false)$/i.test(value);
    case "date":
      // 日付は DuckDB が読める形だけ（YYYYMMDD は読めない）。lib/ingest/table.ts と対で保つ
      return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?$/.test(value);
    default:
      return true; // string / enum は何でも入る
  }
}

/**
 * 組み替えたあとの行を、確定したスキーマと突き合わせる（純粋関数）。
 *
 * 空の値は数えない ―― 未入力はどの型でも起こりうるし、空を弾くと
 * 「まだ埋まっていない欄があるファイル」が一切取り込めなくなる。
 */
export function typeViolations(
  columns: readonly { name: string; type: string }[],
  rows: readonly Record<string, unknown>[],
): TypeViolation[] {
  const out: TypeViolation[] = [];
  for (const c of columns) {
    if (c.type === "string" || c.type === "enum") continue;
    const bad: string[] = [];
    let count = 0;
    for (const r of rows) {
      const v = String(r[c.name] ?? "").trim();
      if (v === "" || fitsType(v, c.type)) continue;
      count++;
      if (bad.length < VIOLATION_EXAMPLES) bad.push(v);
    }
    if (count > 0) out.push({ column: c.name, expected: c.type, count, examples: bad });
  }
  return out;
}

/** 食い違いを人が読める一文にする（API のエラー本文と画面で共用）。 */
export function describeViolations(v: readonly TypeViolation[]): string {
  const label: Record<string, string> = { number: "数値", date: "日付", boolean: "真偽" };
  return v
    .map(
      (x) =>
        `「${x.column}」は${label[x.expected] ?? x.expected}の列ですが、` +
        `${x.count}件が${label[x.expected] ?? x.expected}として読めません（例: ${x.examples.join("、")}）`,
    )
    .join("。");
}
