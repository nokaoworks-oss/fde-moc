import {
  getControlConnection,
  forkBranchData,
  dropBranchData,
} from "@/lib/ontology/store";
import { createBranchDefs, removeBranchDefs } from "@/lib/branches/git";
import { generateId } from "@/lib/utils";

/**
 * ブランチ管理（Global Branching）のレジストリ（DuckDB, server専用）。
 * 「いつ・誰が・どんなブランチを切ったか」と、ブランチ→mainへの提案(proposal)を保持する。
 * ブランチ名は全アプリ横断の「同一空間」の識別子（同じ名前なら同じワークスペース文脈）。
 * ランタイムに増減する管理データなので defs ではなく DB に置く。
 *
 * レジストリ自身は全ブランチ共通なのでコントロールDBに置く。ブランチの実データ
 * （data-<branch>.duckdb）の生成・破棄はここのライフサイクルに追随させる。
 */

export type Branch = {
  name: string;
  createdBy: string;
  createdAt: string;
  status: "active" | "inactive";
  parent: string; // 分岐元ブランチ
};

export type Proposal = {
  id: string;
  branch: string;
  title: string;
  note: string;
  status: "open" | "merged";
  createdBy: string;
  createdAt: string;
};

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists branches (
       name varchar primary key, created_by varchar, created_at varchar,
       status varchar, parent varchar
     )`,
  );
  await c.run(
    `create table if not exists proposals (
       id varchar primary key, branch varchar, title varchar, note varchar,
       status varchar, created_by varchar, created_at varchar
     )`,
  );
  // main を必ず用意（全アプリの既定空間）
  const r = await c.run("select count(*)::int as n from branches where name = 'main'");
  const n = Number((((await r.getRowObjects())[0] ?? { n: 0 }) as { n: number }).n);
  if (n === 0) {
    const p = await c.prepare(`insert into branches values ('main', 'system', $1, 'active', '')`);
    p.bindVarchar(1, new Date().toISOString());
    await p.run();
  }
  return c;
}

function parseBranch(row: Record<string, unknown>): Branch {
  return {
    name: String(row.name),
    createdBy: String(row.created_by ?? ""),
    createdAt: String(row.created_at),
    status: row.status === "inactive" ? "inactive" : "active",
    parent: String(row.parent ?? ""),
  };
}

/** ブランチ一覧（main を先頭、以後は新しい順）。 */
export async function listBranches(): Promise<Branch[]> {
  const c = await ensure();
  const r = await c.run(
    `select * from branches order by case when name = 'main' then 0 else 1 end, created_at desc`,
  );
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parseBranch);
}

export async function branchExists(name: string): Promise<boolean> {
  const c = await ensure();
  const p = await c.prepare("select count(*)::int as n from branches where name = $1");
  p.bindVarchar(1, name);
  const r = await p.run();
  return Number((((await r.getRowObjects())[0] ?? { n: 0 }) as { n: number }).n) > 0;
}

/** ブランチを作成（同名は拒否）。 */
export async function createBranch(input: {
  name: string;
  createdBy: string;
  parent?: string;
}): Promise<Branch> {
  const c = await ensure();
  if (await branchExists(input.name)) throw new Error(`ブランチ「${input.name}」は既に存在します`);
  const branch: Branch = {
    name: input.name,
    createdBy: input.createdBy || "あなた",
    createdAt: new Date().toISOString(),
    status: "active",
    parent: input.parent || "main",
  };
  // 定義とデータを先に用意する（失敗したら中途半端なブランチを登録しない）
  await createBranchDefs(branch.name, branch.parent);
  await forkBranchData(branch.parent, branch.name);
  const p = await c.prepare(`insert into branches values ($1,$2,$3,$4,$5)`);
  p.bindVarchar(1, branch.name);
  p.bindVarchar(2, branch.createdBy);
  p.bindVarchar(3, branch.createdAt);
  p.bindVarchar(4, branch.status);
  p.bindVarchar(5, branch.parent);
  await p.run();
  return branch;
}

/** アクティブ/非アクティブの切替（main は常にアクティブ）。 */
export async function setBranchStatus(
  name: string,
  status: "active" | "inactive",
): Promise<boolean> {
  if (name === "main") return false;
  const c = await ensure();
  const p = await c.prepare("update branches set status = $1 where name = $2");
  p.bindVarchar(1, status);
  p.bindVarchar(2, name);
  await p.run();
  return true;
}

/** ブランチ削除（main は不可。提案とブランチの実データも連動削除）。 */
export async function deleteBranch(name: string): Promise<boolean> {
  if (name === "main") return false;
  const c = await ensure();
  const p = await c.prepare("delete from branches where name = $1");
  p.bindVarchar(1, name);
  await p.run();
  const pp = await c.prepare("delete from proposals where branch = $1");
  pp.bindVarchar(1, name);
  await pp.run();
  await removeBranchDefs(name);
  await dropBranchData(name);
  return true;
}

function parseProposal(row: Record<string, unknown>): Proposal {
  return {
    id: String(row.id),
    branch: String(row.branch),
    title: String(row.title),
    note: String(row.note ?? ""),
    status: row.status === "merged" ? "merged" : "open",
    createdBy: String(row.created_by ?? ""),
    createdAt: String(row.created_at),
  };
}

/** 提案一覧（open 先頭・新しい順）。 */
export async function listProposals(): Promise<Proposal[]> {
  const c = await ensure();
  const r = await c.run(
    `select * from proposals order by case status when 'open' then 0 else 1 end, created_at desc`,
  );
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parseProposal);
}

export async function getProposal(id: string): Promise<Proposal | null> {
  const c = await ensure();
  const p = await c.prepare("select * from proposals where id = $1");
  p.bindVarchar(1, id);
  const r = await p.run();
  const rows = (await r.getRowObjects()) as Record<string, unknown>[];
  return rows[0] ? parseProposal(rows[0]) : null;
}

/** 提案を作成（branch→main のマージ提案）。 */
export async function createProposal(input: {
  branch: string;
  title: string;
  note?: string;
  createdBy: string;
}): Promise<Proposal> {
  const c = await ensure();
  const proposal: Proposal = {
    id: generateId("pr_"),
    branch: input.branch,
    title: input.title,
    note: input.note ?? "",
    status: "open",
    createdBy: input.createdBy || "あなた",
    createdAt: new Date().toISOString(),
  };
  const p = await c.prepare(`insert into proposals values ($1,$2,$3,$4,$5,$6,$7)`);
  p.bindVarchar(1, proposal.id);
  p.bindVarchar(2, proposal.branch);
  p.bindVarchar(3, proposal.title);
  p.bindVarchar(4, proposal.note);
  p.bindVarchar(5, proposal.status);
  p.bindVarchar(6, proposal.createdBy);
  p.bindVarchar(7, proposal.createdAt);
  await p.run();
  return proposal;
}

export async function setProposalStatus(
  id: string,
  status: "open" | "merged",
): Promise<boolean> {
  const c = await ensure();
  const p = await c.prepare("update proposals set status = $1 where id = $2");
  p.bindVarchar(1, status);
  p.bindVarchar(2, id);
  await p.run();
  return true;
}
