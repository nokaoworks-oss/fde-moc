import { getControlConnection } from "@/lib/ontology/store";

/**
 * ビルド記録（CI/CD Build）のストア（DuckDB, server専用）。
 * 「ビルド＝対象データセットのパイプライン再計算」の実行履歴を保持する。
 * 誰が・いつ・どのブランチで・どの対象を・どれだけの時間で・どの結果になったかを記録し、
 * ステージ（ガント用）・データセット別の結果・ログ/エラーを持つ。
 * 履歴はブランチを消しても残したいので、branch 列で識別してコントロールDBに置く。
 */

export type BuildStage = { name: string; startedAt: string; finishedAt?: string };
export type BuildDataset = {
  id: string;
  name: string;
  status: "succeeded" | "failed";
  ms: number;
  rowCount: number;
  startedAt: string;
};
export type BuildStatus = "running" | "succeeded" | "failed" | "canceled";
export type Build = {
  id: string;
  target: string; // 対象データセットID
  targetName: string;
  branch: string;
  executor: string;
  status: BuildStatus;
  startedAt: string;
  finishedAt?: string;
  ms: number;
  stages: BuildStage[];
  datasets: BuildDataset[];
  log: string[];
  error?: string;
};

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists builds (
       id varchar primary key, target varchar, target_name varchar, branch varchar,
       executor varchar, status varchar, started_at varchar, finished_at varchar,
       ms integer, stages varchar, datasets varchar, log varchar, error varchar
     )`,
  );
  return c;
}

function parse(row: Record<string, unknown>): Build {
  return {
    id: String(row.id),
    target: String(row.target),
    targetName: String(row.target_name),
    branch: String(row.branch),
    executor: String(row.executor),
    status: String(row.status) as BuildStatus,
    startedAt: String(row.started_at),
    finishedAt: row.finished_at ? String(row.finished_at) : undefined,
    ms: Number(row.ms ?? 0),
    stages: JSON.parse(String(row.stages ?? "[]")),
    datasets: JSON.parse(String(row.datasets ?? "[]")),
    log: JSON.parse(String(row.log ?? "[]")),
    error: row.error ? String(row.error) : undefined,
  };
}

export async function saveBuild(b: Build): Promise<void> {
  const c = await ensure();
  const p = await c.prepare(
    `insert into builds values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     on conflict (id) do update set
       status=excluded.status, finished_at=excluded.finished_at, ms=excluded.ms,
       stages=excluded.stages, datasets=excluded.datasets, log=excluded.log, error=excluded.error`,
  );
  p.bindVarchar(1, b.id);
  p.bindVarchar(2, b.target);
  p.bindVarchar(3, b.targetName);
  p.bindVarchar(4, b.branch);
  p.bindVarchar(5, b.executor);
  p.bindVarchar(6, b.status);
  p.bindVarchar(7, b.startedAt);
  if (b.finishedAt) p.bindVarchar(8, b.finishedAt);
  else p.bindNull(8);
  p.bindInteger(9, Math.round(b.ms));
  p.bindVarchar(10, JSON.stringify(b.stages));
  p.bindVarchar(11, JSON.stringify(b.datasets));
  p.bindVarchar(12, JSON.stringify(b.log));
  if (b.error) p.bindVarchar(13, b.error);
  else p.bindNull(13);
  await p.run();
}

/** ビルド一覧（新しい順）。 */
export async function listBuilds(limit = 50): Promise<Build[]> {
  const c = await ensure();
  const r = await c.run(`select * from builds order by started_at desc limit ${Number(limit)}`);
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parse);
}

export async function getBuild(id: string): Promise<Build | null> {
  const c = await ensure();
  const p = await c.prepare("select * from builds where id = $1");
  p.bindVarchar(1, id);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows[0] ? parse(rows[0]) : null;
}
