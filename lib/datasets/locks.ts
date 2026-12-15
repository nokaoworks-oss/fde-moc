import type { EditLockDef, OntologyRegistry } from "@/lib/ontology/schema";
import { matchesAll, type Condition } from "@/lib/ontology/filter";

type Row = Record<string, unknown>;

export function lockFor(
  reg: Pick<OntologyRegistry, "editLocks">,
  datasetId: string,
): EditLockDef | undefined {
  return reg.editLocks.find((l) => l.dataset === datasetId);
}

export function lockConditions(lock: EditLockDef): Condition[] {
  if (!lock.column || !lock.until) return [];
  return [
    { attribute: lock.column, op: "notEmpty" },
    { attribute: lock.column, op: "lte", value: lock.until },
  ];
}

export function isLocked(lock: EditLockDef, row: Row): boolean {
  return matchesAll(row, lockConditions(lock));
}

export function lockedRows(
  lock: EditLockDef | undefined,
  rows: (Row | null | undefined)[],
): Row[] {
  if (!lock) return [];
  return rows.filter((r): r is Row => !!r && isLocked(lock, r));
}

function signature(row: Row, columns: readonly string[]): string {
  return JSON.stringify(columns.map((c) => String(row[c] ?? "")));
}

export function changedLockedRows(
  lock: EditLockDef | undefined,
  before: readonly Row[],
  after: readonly Row[],
  columns: readonly string[],
): Row[] {
  if (!lock) return [];
  const tally = (rows: readonly Row[]) => {
    const m = new Map<string, { row: Row; n: number }>();
    for (const r of lockedRows(lock, [...rows])) {
      const k = signature(r, columns);
      const hit = m.get(k);
      if (hit) hit.n++;
      else m.set(k, { row: r, n: 1 });
    }
    return m;
  };
  const b = tally(before);
  const a = tally(after);
  const changed: Row[] = [];
  for (const [k, e] of b) if ((a.get(k)?.n ?? 0) !== e.n) changed.push(e.row);
  for (const [k, e] of a) if (!b.has(k)) changed.push(e.row);
  return changed;
}

export function lockMessage(lock: EditLockDef): string {
  const where =
    lock.column && lock.until ? `（${lock.column} が ${lock.until} 以前）` : "";
  return (
    `${lock.label}${where}はデータロック中のため変更できません。` +
    `変更するときは、データセットの画面でロックを外してください。`
  );
}
