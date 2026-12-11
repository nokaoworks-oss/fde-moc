import { getControlConnection } from "@/lib/ontology/store";
import { generateId } from "@/lib/utils";

/**
 * アプリ内 issue（チケット）ストア（DuckDB, server専用）。
 * データ・定義の保守作業を追跡する（構想の「issueによるチケット管理」）。
 * ランタイムに増減するデータなので defs ではなく DB に置く。
 * target は任意の参照（例: "dataset:ds_xxx" / "object:sale" / "pipeline:pl_xxx"）。
 * 課題はブランチ横断で追うものなのでコントロールDBに置く。
 */

export type Issue = {
  id: string;
  title: string;
  body: string;
  status: "open" | "closed";
  target: string;
  createdAt: string;
  updatedAt: string;
};

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists issues (
       id varchar primary key, title varchar, body varchar,
       status varchar, target varchar, created_at varchar, updated_at varchar
     )`,
  );
  return c;
}

function parse(row: Record<string, unknown>): Issue {
  return {
    id: String(row.id),
    title: String(row.title),
    body: String(row.body ?? ""),
    status: row.status === "closed" ? "closed" : "open",
    target: String(row.target ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listIssues(): Promise<Issue[]> {
  const c = await ensure();
  const r = await c.run(
    "select * from issues order by case status when 'open' then 0 else 1 end, created_at desc",
  );
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parse);
}

export async function createIssue(input: {
  title: string;
  body?: string;
  target?: string;
}): Promise<Issue> {
  const c = await ensure();
  const now = new Date().toISOString();
  const issue: Issue = {
    id: generateId("is_"),
    title: input.title,
    body: input.body ?? "",
    status: "open",
    target: input.target ?? "",
    createdAt: now,
    updatedAt: now,
  };
  const p = await c.prepare(`insert into issues values ($1,$2,$3,$4,$5,$6,$7)`);
  p.bindVarchar(1, issue.id);
  p.bindVarchar(2, issue.title);
  p.bindVarchar(3, issue.body);
  p.bindVarchar(4, issue.status);
  p.bindVarchar(5, issue.target);
  p.bindVarchar(6, issue.createdAt);
  p.bindVarchar(7, issue.updatedAt);
  await p.run();
  return issue;
}

export async function setIssueStatus(
  id: string,
  status: "open" | "closed",
): Promise<boolean> {
  const c = await ensure();
  const p = await c.prepare(
    `update issues set status=$1, updated_at=$2 where id=$3`,
  );
  p.bindVarchar(1, status);
  p.bindVarchar(2, new Date().toISOString());
  p.bindVarchar(3, id);
  await p.run();
  return true;
}

/**
 * 同じ件で開いている issue が無いときだけ起票する（純粋ではないが、ここ 1 か所）。
 *
 * 人が見ていない経路（API 連携の取り込みなど）から起票すると、相手が 5 分おきに
 * 送ってくるだけで issue が積み上がる。**消せない警告が積み上がると、やがて
 * 誰も読まなくなる** ―― 検証ルールの確認済みと同じ理由で、数を増やさない。
 *
 * 同じ件かどうかは「題名＋対象」で見る。だから題名には、どの列が問題かまで
 * 入れておくこと（列が変われば別の件として挙がる）。
 */
export async function createIssueOnce(input: {
  title: string;
  body?: string;
  target?: string;
}): Promise<{ issue: Issue; created: boolean }> {
  const target = input.target ?? "";
  const open = (await listIssues()).find(
    (i) => i.status === "open" && i.title === input.title && i.target === target,
  );
  if (open) return { issue: open, created: false };
  return { issue: await createIssue(input), created: true };
}
