import { getDataset, getDatasetMeta } from "@/lib/datasets/store";
import type { OntologyRegistry } from "@/lib/ontology/schema";

export type MaterializeIssue = {
  key: string;
  column: string;
  expected: string;
  actual: string;
};

export type MaterializeStatus = {
  pipelineId: string;
  label: string;
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  keyColumn: string;
  computed: number;
  confirmed: number;
  pending: number;
  stale: number;
  issues: MaterializeIssue[];
};

const MAX_ROWS = 100_000;
const MAX_ISSUES = 20;

export function same(a: unknown, b: unknown): boolean {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (sa === sb) return true;
  const na = Number(sa);
  const nb = Number(sb);
  return sa !== "" && sb !== "" && Number.isFinite(na) && Number.isFinite(nb) && na === nb;
}

export type Comparison = Pick<MaterializeStatus, "confirmed" | "pending" | "stale" | "issues">;

export function compareRows(
  computed: Record<string, unknown>[],
  actual: Record<string, unknown>[],
  keyColumn: string,
  columns: string[],
  maxIssues = MAX_ISSUES,
): Comparison {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const r of actual) byKey.set(String(r[keyColumn] ?? "").trim(), r);

  let confirmed = 0;
  let pending = 0;
  let stale = 0;
  const issues: MaterializeIssue[] = [];

  for (const row of computed) {
    const key = String(row[keyColumn] ?? "").trim();
    if (key === "") continue;
    const found = byKey.get(key);
    if (!found) {
      pending++;
      continue;
    }
    const diffs = columns.filter((c) => !same(row[c], found[c]));
    if (diffs.length === 0) {
      confirmed++;
      continue;
    }
    stale++;
    for (const c of diffs)
      if (issues.length < maxIssues)
        issues.push({
          key,
          column: c,
          expected: String(row[c] ?? ""),
          actual: String(found[c] ?? ""),
        });
  }
  return { confirmed, pending, stale, issues };
}

async function statusOf(
  pipelineId: string,
  label: string,
  sourceId: string,
  targetId: string,
): Promise<MaterializeStatus | null> {
  const target = await getDatasetMeta(targetId);
  const src = await getDataset(sourceId, MAX_ROWS);
  if (!target || !src) return null;

  const keyColumn = target.keyColumn ?? target.columns[0]?.name;
  if (!keyColumn) return null;

  const targetRows = await getDataset(targetId, MAX_ROWS);

  const srcCols = new Set(src.meta.columns.map((c) => c.name));
  const cols = target.columns.map((c) => c.name).filter((c) => srcCols.has(c));
  const { confirmed, pending, stale, issues } = compareRows(
    src.rows,
    targetRows?.rows ?? [],
    keyColumn,
    cols,
  );

  return {
    pipelineId,
    label,
    sourceId,
    sourceName: src.meta.name,
    targetId,
    targetName: target.name,
    keyColumn,
    computed: src.rows.length,
    confirmed,
    pending,
    stale,
    issues,
  };
}

export async function materializeStatuses(
  reg: OntologyRegistry,
): Promise<MaterializeStatus[]> {
  const out: MaterializeStatus[] = [];
  for (const p of reg.pipelines) {
    if (p.kind === "objectify") continue;
    const into = p.output.materializeInto;
    if (!into) continue;
    const s = await statusOf(p.id, p.label, p.output.dataset, into);
    if (s) out.push(s);
  }
  return out;
}
