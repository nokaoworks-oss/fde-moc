export type ExportColumn = { name: string; label: string; type?: string };

export type ExportTable = {
  name: string;
  columns: ExportColumn[];
  rows: Record<string, unknown>[];
  total?: { column: string; value: number };
};

export type ExportDoc = {
  title: string;
  subtitle?: string;
  tables: ExportTable[];
};

export const cell = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
