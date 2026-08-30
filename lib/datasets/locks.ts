import type { EditLockDef, OntologyRegistry } from "@/lib/ontology/schema";

/**
 * 編集ロック（締め）の判定。純関数・副作用なし。
 *
 * 「この列がこの値以下の行は動かせない」という 1 本の規則だけで表す。
 * 会計の締めが典型だが、業務固有の語はここに出てこない。
 */

/** そのデータセットに掛かっているロック（無ければ undefined）。 */
export function lockFor(
  reg: Pick<OntologyRegistry, "editLocks">,
  datasetId: string,
): EditLockDef | undefined {
  return reg.editLocks.find((l) => l.dataset === datasetId);
}

/** その行がロックの範囲内か。判定列が空の行はロックしない（判定材料が無いため）。 */
export function isLocked(lock: EditLockDef, row: Record<string, unknown>): boolean {
  const v = String(row[lock.column] ?? "").trim();
  return v !== "" && v <= lock.until;
}

/**
 * 変更しようとしている行のうち、ロックに触れるものを返す。
 * 空なら通してよい。
 */
export function lockedRows(
  lock: EditLockDef | undefined,
  rows: (Record<string, unknown> | null | undefined)[],
): Record<string, unknown>[] {
  if (!lock) return [];
  return rows.filter((r): r is Record<string, unknown> => !!r && isLocked(lock, r));
}

/** 画面に出す拒否理由。なぜ止めたのかと、どうすればよいかを併せて返す。 */
export function lockMessage(lock: EditLockDef): string {
  return (
    `${lock.label}（${lock.column} が ${lock.until} 以前）は締め済みのため変更できません。` +
    `訂正するときは、締めていない期間に反対の仕訳を立ててください。`
  );
}
