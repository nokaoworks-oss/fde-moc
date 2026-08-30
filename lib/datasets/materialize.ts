import { getDataset, getDatasetMeta } from "@/lib/datasets/store";
import type { OntologyRegistry } from "@/lib/ontology/schema";

/**
 * 「確定（materialization）」の整合チェック（server専用）。
 *
 * パイプラインは読み取り専用なので、計算結果を業務データとして残すには取込元へ
 * 書き戻す必要がある（年次繰越が典型）。ただし書き戻した行は実データになり
 * パイプラインの管理から外れるため、あとで上流が変わると **書き戻し済みの内容だけが
 * 古いまま残る**。放っておくと誰にも気づかれない。
 *
 * ここでは defs の `output.materializeInto` 宣言を手がかりに、
 * 「今計算するとどうなるか」と「確定済みの実データ」を主キーで突き合わせる。
 * 業務非依存: 会計の繰越に限らず、締め処理・スナップショット確定でも同じ問題が起きる。
 */

/** 確定済みの行が計算結果と食い違っている箇所。 */
export type MaterializeIssue = {
  key: string;
  column: string;
  expected: string; // 今計算するとこうなる
  actual: string; // 確定済みの実データ
};

export type MaterializeStatus = {
  pipelineId: string;
  label: string;
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  keyColumn: string;
  computed: number; // 計算結果の行数
  confirmed: number; // 確定済みで一致
  pending: number; // まだ確定していない
  stale: number; // 確定済みだが食い違う
  issues: MaterializeIssue[];
};

const MAX_ROWS = 100_000;
/** 画面に出す食い違いの上限（全部出しても読めない）。 */
const MAX_ISSUES = 20;

/** 値の比較。DuckDB 側は全て VARCHAR なので、数値として読めるものは数値で比べる。 */
export function same(a: unknown, b: unknown): boolean {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (sa === sb) return true;
  const na = Number(sa);
  const nb = Number(sb);
  return sa !== "" && sb !== "" && Number.isFinite(na) && Number.isFinite(nb) && na === nb;
}

/** 突き合わせの結果（件数と食い違いの中身）。 */
export type Comparison = Pick<MaterializeStatus, "confirmed" | "pending" | "stale" | "issues">;

/**
 * 計算結果と確定済みの実データを主キーで突き合わせる（純関数・副作用なし）。
 * ここだけ取り出してテストできるように、DBアクセスとは分けてある。
 */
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
    if (key === "") continue; // 主キーが空の行は確定の対象外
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

/** 宣言のあるパイプライン 1 本ぶんの状態。対象が消えていれば null。 */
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

  // 比べるのは「両方に存在する列」だけ。確定先にしか無い列は書き戻しの対象外なので触らない。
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

/** 確定の宣言があるパイプラインすべての状態。 */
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
