import { promises as fs } from "fs";
import path from "path";
import { defsDir } from "@/lib/branches/git";

/**
 * リポジトリ（宣言的定義）ツリーの走査（server専用）。
 * SaaS ではテナントの実フォルダをユーザーに触らせないため、サーバが自テナントの defs/ を
 * 読み取り、アプリ内で表示できる論理ツリー（相対パスのみ）に変換する。実体パスは公開しない。
 * 各ファイルには種別(kind)と「編集画面のリンク(editHref)」を付け、選択でその画面へ遷移できるようにする。
 */


/** ファイル種別（アイコン・編集導線の決定に使う）。トップ階層のフォルダ名に対応。 */
export type DefKind =
  | "ontology"
  | "pipeline"
  | "workshop"
  | "rule"
  | "action"
  | "flow"
  | "trigger"
  | "connection"
  | "contour"
  | "document"
  | "ai";

export type TreeNode = {
  name: string;
  path: string; // リポジトリ相対（例: defs/objects/customer.json）
  type: "dir" | "file";
  kind?: DefKind; // file のときの種別
  editHref?: string; // file のとき、その定義を編集できるアプリ画面へのリンク
  children?: TreeNode[];
};

const KIND_BY_DIR: Record<string, DefKind> = {
  objects: "ontology",
  pipelines: "pipeline",
  dashboards: "workshop",
  rules: "rule",
  actions: "action",
  flows: "flow",
  triggers: "trigger",
  connections: "connection",
  contours: "contour",
  documents: "document",
};

/**
 * 表示用の論理パス（常に "defs/..." の POSIX 表記）。
 * ブランチでは実体が作業ツリー側にあるが、画面上のパスは main と同じに保つ。
 */
const rel = (abs: string, root: string) =>
  ["defs", ...path.relative(root, abs).split(path.sep)].join("/");

/** その定義を編集できるアプリ画面のリンクを決める（種別依存の型は defs から読む）。 */
async function editHrefFor(kind: DefKind, absFile: string, fileName: string): Promise<string | undefined> {
  const readObject = async (key: "object" | "target" | "on"): Promise<string | undefined> => {
    try {
      const raw = JSON.parse(await fs.readFile(absFile, "utf8"));
      if (key === "on") return raw?.on?.object; // trigger
      return raw?.[key];
    } catch {
      return undefined;
    }
  };
  switch (kind) {
    case "ontology":
      return `/ontology?type=${fileName.replace(/\.json$/, "")}`;
    case "pipeline":
      return "/pipelines";
    case "workshop":
      return "/dashboard";
    case "connection":
      return "/connections";
    case "contour":
      return "/analysis";
    case "action":
    case "flow":
    case "document": {
      const obj = await readObject("object");
      return obj ? `/ontology?type=${obj}` : "/ontology";
    }
    case "trigger": {
      const obj = await readObject("on");
      return obj ? `/ontology?type=${obj}` : "/ontology";
    }
    case "rule": {
      const obj = await readObject("target");
      return obj ? `/ontology?type=${obj}` : "/ontology";
    }
    default:
      return undefined; // ai 台本など専用編集画面が無いものは遷移しない
  }
}

async function walk(absDir: string, root: string): Promise<TreeNode[]> {
  const entries = await fs.readdir(absDir, { withFileTypes: true }).catch(() => []);
  const dirs = entries
    .filter((e) => e.isDirectory() && e.name !== ".git")
    .sort((a, b) => a.name.localeCompare(b.name));
  const files = entries
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .sort((a, b) => a.name.localeCompare(b.name));

  const nodes: TreeNode[] = [];
  for (const d of dirs) {
    const abs = path.join(absDir, d.name);
    nodes.push({ name: d.name, path: rel(abs, root), type: "dir", children: await walk(abs, root) });
  }
  for (const f of files) {
    const abs = path.join(absDir, f.name);
    const relPath = rel(abs, root);
    const dir = relPath.split("/")[1]; // defs/<dir>/... の <dir>
    const kind: DefKind = KIND_BY_DIR[dir] ?? "ai";
    nodes.push({
      name: f.name,
      path: relPath,
      type: "file",
      kind,
      editHref: await editHrefFor(kind, abs, f.name),
    });
  }
  return nodes;
}

/** defs/ ルートのツリーを返す（現在ブランチの実体を走査する）。 */
export async function defsTree(): Promise<TreeNode> {
  const root = await defsDir();
  return { name: "defs", path: "defs", type: "dir", children: await walk(root, root) };
}

/**
 * defs/ 配下の .json のみ内容を読む（パストラバーサル防止）。
 * 論理パス "defs/..." を現在ブランチの実体に解決し、その配下かつ .json のときだけ許可する。
 */
export async function readDefFile(relPath: string): Promise<{ path: string; content: string }> {
  const root = await defsDir();
  const inner = relPath.split(/[\\/]/).slice(1).join(path.sep); // 先頭の "defs" を落とす
  const abs = path.resolve(root, inner);
  if (!abs.startsWith(root + path.sep) || !abs.endsWith(".json")) {
    throw new Error("不正なパスです");
  }
  return { path: rel(abs, root), content: await fs.readFile(abs, "utf8") };
}
