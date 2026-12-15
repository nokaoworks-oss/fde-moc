export type LineageNodeKind =
  | "dataset"
  | "derived"
  | "pipeline"
  | "object"
  | "dashboard"
  | "app";

export type LineageState = {
  build: "succeeded" | "failed" | "running" | "canceled" | "never";
  lastBuiltAt?: string;
  buildMs?: number;
  outOfDate: { data: "parent" | "ancestor" | null; logic: boolean };
  openIssues: number;
  rowCount?: number;
  size?: { rows: number; columns: number };
  columns?: string[];
};

export type LineageNode = {
  id: string;
  label: string;
  kind: LineageNodeKind;
  depth: number;
  state: LineageState;
};

export type LineageEdge = { id: string; from: string; to: string; label?: string };
