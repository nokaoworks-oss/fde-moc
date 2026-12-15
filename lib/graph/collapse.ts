export type Link = { from: string; to: string };

export type Adjacency = {
  upSet: Set<string>;
  downSet: Set<string>;
  upstream: Map<string, string[]>;
  downstream: Map<string, string[]>;
};

export function buildAdjacency(edges: Link[]): Adjacency {
  const upSet = new Set<string>();
  const downSet = new Set<string>();
  const upstream = new Map<string, string[]>();
  const downstream = new Map<string, string[]>();
  for (const e of edges) {
    upSet.add(e.to);
    downSet.add(e.from);
    downstream.set(e.from, [...(downstream.get(e.from) ?? []), e.to]);
    upstream.set(e.to, [...(upstream.get(e.to) ?? []), e.from]);
  }
  return { upSet, downSet, upstream, downstream };
}

export function reachable(adj: Adjacency, id: string, dir: "left" | "right"): Set<string> {
  const step = dir === "right" ? adj.downstream : adj.upstream;
  const out = new Set<string>();
  const queue = [...(step.get(id) ?? [])];
  for (const n of queue) out.add(n);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nb of step.get(cur) ?? []) {
      if (!out.has(nb)) {
        out.add(nb);
        queue.push(nb);
      }
    }
  }
  return out;
}

export function toggled(
  hidden: ReadonlySet<string>,
  adj: Adjacency,
  id: string,
  dir: "left" | "right",
): Set<string> {
  const step = dir === "right" ? adj.downstream : adj.upstream;
  const direct = step.get(id) ?? [];
  if (direct.length === 0) return new Set(hidden);
  const all = reachable(adj, id, dir);
  const next = new Set(hidden);
  const collapsed = direct.some((n) => hidden.has(n));
  for (const n of all) {
    if (collapsed) next.delete(n);
    else next.add(n);
  }
  return next;
}

export function computeHiddenNodes(
  activeIds: ReadonlySet<string>,
  edges: Link[],
  explicitlyHidden: ReadonlySet<string>,
): Set<string> {
  const upstream = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!activeIds.has(e.from) || !activeIds.has(e.to)) continue;
    if (!upstream.has(e.to)) upstream.set(e.to, new Set());
    upstream.get(e.to)!.add(e.from);
  }
  const pinned = new Set<string>();
  for (const e of edges) {
    if (!activeIds.has(e.from) || !activeIds.has(e.to)) continue;
    if (explicitlyHidden.has(e.to)) pinned.add(e.from);
    if (explicitlyHidden.has(e.from)) pinned.add(e.to);
  }
  const hidden = new Set([...explicitlyHidden].filter((id) => activeIds.has(id)));
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of activeIds) {
      if (hidden.has(id) || pinned.has(id)) continue;
      const sources = upstream.get(id);
      if (sources && sources.size > 0 && [...sources].every((s) => hidden.has(s))) {
        hidden.add(id);
        changed = true;
      }
    }
  }
  return hidden;
}

export function upstreamGraph<N extends { id: string }, E extends Link>(
  nodes: readonly N[],
  edges: readonly E[],
  nodeId: string,
): { nodes: N[]; edges: E[] } {
  const keep = reachable(buildAdjacency([...edges]), nodeId, "left");
  keep.add(nodeId);
  return {
    nodes: nodes.filter((n) => keep.has(n.id)),
    edges: edges.filter((e) => keep.has(e.from) && keep.has(e.to)),
  };
}
