import {
  getControlConnection,
  forkBranchData,
  dropBranchData,
} from "@/lib/ontology/store";
import { createBranchDefs, removeBranchDefs } from "@/lib/branches/git";
import { generateId } from "@/lib/utils";

export type Branch = {
  name: string;
  createdBy: string;
  createdAt: string;
  status: "active" | "inactive";
  parent: string;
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
