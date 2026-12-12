import type { EditLockDef, OntologyRegistry } from "@/lib/ontology/schema";
import { matchesAll, type Condition } from "@/lib/ontology/filter";

/**
 * 編集ロック（締め）の判定。純関数・副作用なし。
 *
 * 「この列がこの値以下の行は動かせない」という 1 本の規則だけで表す。
 * 会計の締めが典型だが、業務固有の語はここに出てこない。
 *
 * 判定は必ずここを通す。書き込み経路ごとに条件を書くと、経路が増えたときに
 * 付け忘れる（実際、行単位の API だけが締めを見ていて、取り込み直しと
 * データセット削除は素通りしていた）。
 */

type Row = Record<string, unknown>;

/** そのデータセットに掛かっているロック（無ければ undefined）。 */
export function lockFor(
  reg: Pick<OntologyRegistry, "editLocks">,
  datasetId: string,
): EditLockDef | undefined {
  return reg.editLocks.find((l) => l.dataset === datasetId);
}

/**
 * ロックを「条件」として表す。
 * オブジェクト（JS）でもデータセット（SQL）でも同じ条件式で評価できるので、
 * ロックの意味が場所によってずれない（lib/ontology/filter.ts）。
 *
 * **条件が空＝全行**（JS の `matchesAll` も SQL の `conditionsToSql` も、
 * 条件なしは真）。画面から掛けられるのはこの形だけ。
 *
 * 列と値が宣言されているときだけ行を絞る（会計の締めのために先に作った形）。
 * そのときは判定列が空の行をロックしない ―― 判定材料が無いものを止めても直せない。
 */
export function lockConditions(lock: EditLockDef): Condition[] {
  if (!lock.column || !lock.until) return [];
  return [
    { attribute: lock.column, op: "notEmpty" },
    { attribute: lock.column, op: "lte", value: lock.until },
  ];
}

/** その行がロックの範囲内か。 */
export function isLocked(lock: EditLockDef, row: Row): boolean {
  return matchesAll(row, lockConditions(lock));
}

/**
 * 変更しようとしている行のうち、ロックに触れるものを返す。
 * 空なら通してよい。
 */
export function lockedRows(
  lock: EditLockDef | undefined,
  rows: (Row | null | undefined)[],
): Row[] {
  if (!lock) return [];
  return rows.filter((r): r is Row => !!r && isLocked(lock, r));
}

/** 行の内容を比べるための署名（列の順序に依らない）。 */
function signature(row: Row, columns: readonly string[]): string {
  return JSON.stringify(columns.map((c) => String(row[c] ?? "")));
}

/**
 * 締めの中で内容が変わる行を返す。
 *
 * 取り込み直しのように「大量に書き換えるが、締めた期の中身は同じはず」という
 * 操作を通すためのもの。締めの中が前後で同じなら、触れていないものとして扱う。
 * 逆に 1 行でも増減・変化していれば、それは締めを動かす操作なので止める。
 *
 * 「締めた期は動かせない」を守りつつ、締めの外の運用は止めない。
 */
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
  for (const [k, e] of b) if ((a.get(k)?.n ?? 0) !== e.n) changed.push(e.row); // 消えた・減った
  for (const [k, e] of a) if (!b.has(k)) changed.push(e.row); // 増えた
  return changed;
}

/** 画面に出す拒否理由。なぜ止めたのかと、どうすればよいかを併せて返す。 */
export function lockMessage(lock: EditLockDef): string {
  const where =
    lock.column && lock.until ? `（${lock.column} が ${lock.until} 以前）` : "";
  return (
    `${lock.label}${where}はデータロック中のため変更できません。` +
    `変更するときは、データセットの画面でロックを外してください。`
  );
}
