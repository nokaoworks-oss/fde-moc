import { promises as fs } from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { currentBranch, DEFAULT_BRANCH } from "@/lib/branches/context";
import { defsGitRoot, defsRoot } from "@/lib/storage/paths";

const run = promisify(execFile);

const MAIN_DEFS = () => defsRoot();
const GIT_ROOT = () => defsGitRoot();
const GIT_DIR = async () => path.join(await GIT_ROOT(), "git");

const worktreePath = async (branch: string) =>
  path.join(await GIT_ROOT(), `wt-${encodeURIComponent(branch)}`);

const exists = (p: string) => fs.stat(p).then(() => true, () => false);

const g = globalThis as unknown as {
  __fdemocGitQueue?: Map<string, Promise<unknown>>;
  __fdemocGitReady?: Set<string>;
};

async function serial<T>(fn: () => Promise<T>): Promise<T> {
  const key = await GIT_DIR();
  const queues = (g.__fdemocGitQueue ??= new Map<string, Promise<unknown>>());
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(key, next.catch(() => undefined));
  return next;
}

function ready(): Set<string> {
  if (!g.__fdemocGitReady) g.__fdemocGitReady = new Set();
  return g.__fdemocGitReady;
}

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run("git", ["--git-dir", await GIT_DIR(), ...args], {
    cwd: cwd ?? (await GIT_ROOT()),
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

async function gitMain(args: string[]): Promise<string> {
  const main = await MAIN_DEFS();
  return git(["--work-tree", main, "-c", "core.bare=false", ...args], main);
}

async function gitBranch(branch: string, args: string[]): Promise<string> {
  const wt = await worktreePath(branch);
  const { stdout } = await run("git", ["-C", wt, ...args], {
    cwd: wt,
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

async function initRepo(): Promise<void> {
  const gitDir = await GIT_DIR();
  if (await exists(path.join(gitDir, "HEAD"))) return;
  await fs.mkdir(await GIT_ROOT(), { recursive: true });
  await fs.mkdir(await MAIN_DEFS(), { recursive: true });
  await run("git", ["init", "--bare", "-q", gitDir]);
  await git(["symbolic-ref", "HEAD", `refs/heads/${DEFAULT_BRANCH}`]);
  await git(["config", "core.autocrlf", "false"]);
  await git(["config", "user.email", "app@fdemoc.local"]);
  await git(["config", "user.name", "アプリ"]);
  await gitMain(["add", "-A"]);
  await gitMain(["commit", "-q", "--allow-empty", "-m", "現在の定義を初期状態として記録"]);
}

async function syncMain(): Promise<void> {
  await gitMain(["add", "-A"]);
  await gitMain(["commit", "-q", "-m", "main の定義を同期"]).catch(() => undefined);
}

async function initWorktree(branch: string, parent = DEFAULT_BRANCH): Promise<void> {
  const wt = await worktreePath(branch);
  if (await exists(path.join(wt, ".git"))) return;
  await initRepo();
  await syncMain();
  await fs.rm(wt, { recursive: true, force: true });
  await git(["worktree", "prune"]);
  const known = (await git(["branch", "--list", branch])).trim();
  const from = (await git(["branch", "--list", parent])).trim() ? parent : DEFAULT_BRANCH;
  await git(
    known
      ? ["worktree", "add", "-q", wt, branch]
      : ["worktree", "add", "-q", wt, "-b", branch, from],
  );
}

export async function defsDirFor(branch: string): Promise<string> {
  if (branch === DEFAULT_BRANCH) return MAIN_DEFS();
  const key = `${await GIT_ROOT()}::${branch}`;
  if (!ready().has(key)) {
    await serial(() => initWorktree(branch));
    ready().add(key);
  }
  return worktreePath(branch);
}

export async function defsDir(): Promise<string> {
  return defsDirFor(await currentBranch());
}

export async function commitDefs(message: string): Promise<void> {
  const branch = await currentBranch();
  try {
    await serial(async () => {
      if (branch === DEFAULT_BRANCH) {
        await initRepo();
        await gitMain(["add", "-A"]);
        await gitMain(["commit", "-q", "-m", message]).catch(() => undefined);
        return;
      }
      await initWorktree(branch);
      await gitBranch(branch, ["add", "-A"]);
      await gitBranch(branch, ["commit", "-q", "-m", message]).catch(() => undefined);
    });
  } catch {
  }
}

export async function createBranchDefs(branch: string, parent: string): Promise<void> {
  await serial(() => initWorktree(branch, parent));
  ready().add(`${await GIT_ROOT()}::${branch}`);
}

async function syncBranch(branch: string): Promise<void> {
  await initWorktree(branch);
  await gitBranch(branch, ["add", "-A"]);
  await gitBranch(branch, ["commit", "-q", "-m", "ブランチの定義を同期"]).catch(() => undefined);
}

export type DefChange = { status: "added" | "modified" | "deleted"; path: string };

const STATUS: Record<string, DefChange["status"]> = { A: "added", M: "modified", D: "deleted" };

export async function diffAgainstMain(
  branch: string,
): Promise<{ changes: DefChange[]; patch: string }> {
  return serial(async () => {
    await initRepo();
    await syncMain();
    await syncBranch(branch);
    const range = `${DEFAULT_BRANCH}...${branch}`;
    const raw = await git(["diff", "--name-status", range]);
    const changes = raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [code, ...rest] = l.split("\t");
        return { status: STATUS[code[0]] ?? "modified", path: `defs/${rest.join("\t")}` };
      });
    const patch = changes.length ? await git(["diff", "--unified=3", range]) : "";
    return { changes, patch };
  });
}

export async function conflictsWithMain(branch: string): Promise<string[]> {
  return serial(async () => {
    await initRepo();
    await syncMain();
    await syncBranch(branch);
    try {
      await git(["merge-tree", "--write-tree", "--name-only", DEFAULT_BRANCH, branch]);
      return [];
    } catch (e) {
      const out = String((e as { stdout?: string }).stdout ?? "");
      const lines = out.split("\n").slice(1);
      const end = lines.findIndex((l) => l.trim() === "");
      return lines
        .slice(0, end === -1 ? lines.length : end)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((p) => `defs/${p}`);
    }
  });
}

export async function mergeIntoMain(
  branch: string,
  resolutions: Record<string, "main" | "branch">,
  message: string,
): Promise<void> {
  return serial(async () => {
    await initRepo();
    await syncMain();
    await syncBranch(branch);
    await gitMain(["merge", "--no-commit", "--no-ff", branch]).catch(() => undefined);
    for (const [logical, pick] of Object.entries(resolutions)) {
      const file = logical.replace(/^defs\//, "");
      await gitMain(["checkout", pick === "branch" ? "--theirs" : "--ours", "--", file]).catch(
        () => undefined,
      );
    }
    await gitMain(["add", "-A"]);
    await gitMain(["commit", "-q", "-m", message]).catch(() => undefined);
  });
}

export async function removeBranchDefs(branch: string): Promise<void> {
  if (branch === DEFAULT_BRANCH) return;
  ready().delete(`${await GIT_ROOT()}::${branch}`);
  await serial(async () => {
    if (!(await exists(path.join(await GIT_DIR(), "HEAD")))) return;
    const wt = await worktreePath(branch);
    await git(["worktree", "remove", "--force", wt]).catch(() => undefined);
    await fs.rm(wt, { recursive: true, force: true });
    await git(["worktree", "prune"]).catch(() => undefined);
    await git(["branch", "-D", branch]).catch(() => undefined);
  });
}
