import type { LineageNode } from "./types";

export function stripRawDetail(node: LineageNode): LineageNode {
  const state = { ...node.state };
  delete state.columns;
  delete state.rowCount;
  delete state.size;
  return { ...node, state };
}
