import { getControlConnection } from "@/lib/ontology/store";
import { generateId } from "@/lib/utils";
import type { ScheduleOutcome } from "@/lib/schedules/decide";

/**
 * スケジュールの実行履歴（server専用）。
 *
 * 宣言（defs/schedules）とは分けて持つ。設定は Git、実績は DB ――
 * 混ぜると設定を直すたびに履歴の差分が出る。
 */
export type ScheduleRun = {
  id: string;
  scheduleId: string;
  at: string;
  outcome: ScheduleOutcome;
  /** ビルドを起こしたときだけ入る。「無視」のときは無い。 */
  buildId?: string;
  reason: string;
};

// `at` は DuckDB の予約語なので列名にできない（`ran_at` にしてある）。
async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists schedule_runs (
       id varchar primary key, schedule_id varchar, ran_at varchar,
       outcome varchar, build_id varchar, reason varchar
     )`,
  );
  return c;
}

export async function recordRun(input: Omit<ScheduleRun, "id">): Promise<ScheduleRun> {
  const c = await ensure();
  const run: ScheduleRun = { id: generateId("sr"), ...input };
  const p = await c.prepare(
    `insert into schedule_runs (id, schedule_id, ran_at, outcome, build_id, reason)
     values ($1,$2,$3,$4,$5,$6)`,
  );
  p.bindVarchar(1, run.id);
  p.bindVarchar(2, run.scheduleId);
  p.bindVarchar(3, run.at);
  p.bindVarchar(4, run.outcome);
  if (run.buildId === undefined) p.bindNull(5);
  else p.bindVarchar(5, run.buildId);
  p.bindVarchar(6, run.reason);
  await p.run();
  return run;
}

/** 実行履歴（新しい順）。scheduleId を省くと全件。 */
export async function listRuns(scheduleId?: string, limit = 50): Promise<ScheduleRun[]> {
  const c = await ensure();
  const r = scheduleId
    ? await (async () => {
        const p = await c.prepare(
          `select * from schedule_runs where schedule_id=$1 order by ran_at desc limit ${Number(limit)}`,
        );
        p.bindVarchar(1, scheduleId);
        return p.run();
      })()
    : await c.run(`select * from schedule_runs order by ran_at desc limit ${Number(limit)}`);
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    scheduleId: String(row.schedule_id),
    at: String(row.ran_at),
    outcome: String(row.outcome) as ScheduleOutcome,
    buildId: row.build_id == null ? undefined : String(row.build_id),
    reason: String(row.reason ?? ""),
  }));
}
