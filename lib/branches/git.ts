import { promises as fs } from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { currentBranch, DEFAULT_BRANCH } from "@/lib/branches/context";
import { defsGitRoot, defsRoot } from "@/lib/storage/paths";

const run = promisify(execFile);

/**
 * defs（宣言的定義）のブランチ分離を「実の Git」で行う（server専用）。
 *
 * なぜ自前のオーバーレイでなく Git か: 差分・履歴・作者・衝突検出・3-way マージが
 * すべて無料で手に入り、「defs が唯一の真実」というキーストーンが文字通り成立するため。
 *
 * 配置:
 * - main の defs … プロジェクト内の実体 defs/（アプリのリポジトリが版管理するそのもの）
 * - 作業用 git   … lib/storage/paths の defsGitRoot()/git（bare）＋ wt-<branch>（作業ツリー）
 *
 * アプリ自身のリポジトリは使わない。master に未コミット変更があると merge できず、
 * checkout 済みブランチの worktree も作れないため。プロジェクト外に置くのは DuckDB と
 * 同じ理由（Turbopack の監視を荒らさない）だが、未マージのブランチ作業は失うと戻せない
 * ので一時領域ではなく永続領域に置く。
 */

/**
 * main の defs 実体（既定はプロジェクト内。本番は永続ボリュームを指す）と、
 * 作業用 git の置き場。どちらも作業空間ごとに分かれる。
 *
 * 起動時の定数にはできない（作業空間はリクエストごとに決まる）ので、
 * 使うたびに解決する。
 */
const MAIN_DEFS = () => defsRoot();
const GIT_ROOT = () => defsGitRoot();
const GIT_DIR = async () => path.join(await GIT_ROOT(), "git");

const worktreePath = async (branch: string) =>
  path.join(await GIT_ROOT(), `wt-${encodeURIComponent(branch)}`);

const exists = (p: string) => fs.stat(p).then(() => true, () => false);

// git は 1 プロセス 1 インデックス。並行実行するとロック衝突するので直列化する。
const g = globalThis as unknown as {
  __fdemocGitQueue?: Map<string, Promise<unknown>>;
  __fdemocGitReady?: Set<string>;
};

/**
 * git は 1 リポジトリ 1 インデックス。直列化は **リポジトリ単位**にする
 * （1 本にすると別の作業空間の git 操作まで順番待ちになる）。
 */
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

/** main の作業ツリー（プロジェクトの defs/）に対する git。 */
async function gitMain(args: string[]): Promise<string> {
  const main = await MAIN_DEFS();
  return git(["--work-tree", main, "-c", "core.bare=false", ...args], main);
}

/** ブランチの作業ツリーに対する git。 */
async function gitBranch(branch: string, args: string[]): Promise<string> {
  const wt = await worktreePath(branch);
  const { stdout } = await run("git", ["-C", wt, ...args], {
    cwd: wt,
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

/** bare リポジトリを用意し、現在の defs/ を main の初期コミットにする。 */
async function initRepo(): Promise<void> {
  const gitDir = await GIT_DIR();
  if (await exists(path.join(gitDir, "HEAD"))) return;
  await fs.mkdir(await GIT_ROOT(), { recursive: true });
  await fs.mkdir(await MAIN_DEFS(), { recursive: true });
  await run("git", ["init", "--bare", "-q", gitDir]);
  await git(["symbolic-ref", "HEAD", `refs/heads/${DEFAULT_BRANCH}`]);
  // JSON の行末を環境依存で揺らさない／コミットに必要な既定 identity
  await git(["config", "core.autocrlf", "false"]);
  await git(["config", "user.email", "app@fdemoc.local"]);
  await git(["config", "user.name", "アプリ"]);
  await gitMain(["add", "-A"]);
  await gitMain(["commit", "-q", "--allow-empty", "-m", "現在の定義を初期状態として記録"]);
}

/**
 * main の defs の未コミット変更を取り込む。アプリ外での編集（エディタ・git 操作）も
 * 拾わないと、分岐元が古いままのブランチができてしまう。
 */
async function syncMain(): Promise<void> {
  await gitMain(["add", "-A"]);
  await gitMain(["commit", "-q", "-m", "main の定義を同期"]).catch(() => undefined);
}

/** ブランチの作業ツリーを用意する（消えていれば分岐元から作り直す＝自己修復）。 */
async function initWorktree(branch: string, parent = DEFAULT_BRANCH): Promise<void> {
  const wt = await worktreePath(branch);
  if (await exists(path.join(wt, ".git"))) return;
  await initRepo();
  await syncMain();
  // 登録だけ残った残骸があれば掃除してから作る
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

/** その定義の読み書き先ディレクトリ。main はプロジェクト内、他はブランチの作業ツリー。 */
export async function defsDirFor(branch: string): Promise<string> {
  if (branch === DEFAULT_BRANCH) return MAIN_DEFS();
  // 用意済みかどうかは作業空間ごとに覚える（別の作業空間の同名ブランチと混ぜない）
  const key = `${await GIT_ROOT()}::${branch}`;
  if (!ready().has(key)) {
    await serial(() => initWorktree(branch));
    ready().add(key);
  }
  return worktreePath(branch);
}

/** 現在ブランチの defs ディレクトリ。loader・repository・AI台本すべてがここを見る。 */
export async function defsDir(): Promise<string> {
  return defsDirFor(await currentBranch());
}

/**
 * defs の変更をコミットする（誰がいつ何を変えたかの履歴＝提案の差分の素）。
 * ファイル書込は既に済んでいるので、git が失敗しても API は失敗させない。
 */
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
    // git が無い/壊れている環境でも定義の読み書き自体は動かす
  }
}

/** ブランチ作成時に、分岐元の定義から作業ツリーを用意する。 */
export async function createBranchDefs(branch: string, parent: string): Promise<void> {
  await serial(() => initWorktree(branch, parent));
  ready().add(`${await GIT_ROOT()}::${branch}`);
}

/** ブランチ側の未コミット変更を取り込む（差分・マージの前に必ず通す）。 */
async function syncBranch(branch: string): Promise<void> {
  await initWorktree(branch);
  await gitBranch(branch, ["add", "-A"]);
  await gitBranch(branch, ["commit", "-q", "-m", "ブランチの定義を同期"]).catch(() => undefined);
}

/** 提案の中身: 定義ファイル単位の変更。 */
export type DefChange = { status: "added" | "modified" | "deleted"; path: string };

const STATUS: Record<string, DefChange["status"]> = { A: "added", M: "modified", D: "deleted" };

/**
 * ブランチが main に対して何を変えたか（分岐点からの差分）。
 * 変更ファイル一覧と、そのまま見せられる unified diff を返す。
 */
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

/**
 * マージしたら衝突するファイル（分岐後に main 側でも同じファイルが変わった場合）。
 * merge-tree のドライランなので作業ツリーには一切触れない。
 */
export async function conflictsWithMain(branch: string): Promise<string[]> {
  return serial(async () => {
    await initRepo();
    await syncMain();
    await syncBranch(branch);
    try {
      await git(["merge-tree", "--write-tree", "--name-only", DEFAULT_BRANCH, branch]);
      return []; // 正常終了＝衝突なし
    } catch (e) {
      // 衝突時: 1行目=ツリーoid、続く空行までが衝突ファイル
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

/**
 * ブランチを main にマージする（定義だけ。データはマージしない）。
 * 衝突ファイルは resolutions でファイル単位に「main を採る/ブランチを採る」を指定する。
 */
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
      // ours=main / theirs=ブランチ。JSON の行マージはせずファイル単位で採用する。
      await gitMain(["checkout", pick === "branch" ? "--theirs" : "--ours", "--", file]).catch(
        () => undefined,
      );
    }
    await gitMain(["add", "-A"]);
    await gitMain(["commit", "-q", "-m", message]).catch(() => undefined);
  });
}

/** ブランチ削除時に作業ツリーと git ブランチを破棄する。 */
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
