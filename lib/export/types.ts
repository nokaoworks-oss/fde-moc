/**
 * 書き出しの共通形（server専用）。
 *
 * データセット・オントロジー・業務アプリという入口の違いを、ここで 1 つの形に
 * 揃える。以後の CSV / Excel / Markdown 生成は、この形だけを見ればよい
 * （出力形式が増えても入口側は無改修）。
 */

export type ExportColumn = { name: string; label: string; type?: string };

export type ExportTable = {
  name: string;
  columns: ExportColumn[];
  rows: Record<string, unknown>[];
  /** 数値列の合計（帳票として出すとき合計行になる）。 */
  total?: { column: string; value: number };
};

export type ExportDoc = {
  title: string;
  subtitle?: string;
  tables: ExportTable[];
};

export const cell = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
