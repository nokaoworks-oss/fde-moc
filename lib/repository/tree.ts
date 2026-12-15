import { promises as fs } from "fs";
import path from "path";
import { defsDir } from "@/lib/branches/git";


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
  path: string;
  type: "dir" | "file";
  kind?: DefKind;
  editHref?: string;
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

const rel = (abs: string, root: string) =>
  ["defs", ...path.relative(root, abs).split(path.sep)].join("/");

async function editHrefFor(kind: DefKind, absFile: string, fileName: string): Promise<string | undefined> {
  const readObject = async (key: "object" | "target" | "on"): Promise<string | undefined> => {
    try {
      const raw = JSON.parse(await fs.readFile(absFile, "utf8"));
      if (key === "on") return raw?.on?.object;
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
      return undefined;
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
    const dir = relPath.split("/")[1];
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

export async function defsTree(): Promise<TreeNode> {
  const root = await defsDir();
  return { name: "defs", path: "defs", type: "dir", children: await walk(root, root) };
}

export async function readDefFile(relPath: string): Promise<{ path: string; content: string }> {
  const root = await defsDir();
  const inner = relPath.split(/[\\/]/).slice(1).join(path.sep);
  const abs = path.resolve(root, inner);
  if (!abs.startsWith(root + path.sep) || !abs.endsWith(".json")) {
    throw new Error("不正なパスです");
  }
  return { path: rel(abs, root), content: await fs.readFile(abs, "utf8") };
}
