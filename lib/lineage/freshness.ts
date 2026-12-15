export function outOfDate(
  id: string,
  updatedAt: Map<string, string>,
  depsOf: Map<string, string[]>,
): "parent" | "ancestor" | null {
  const mine = updatedAt.get(id);
  if (mine === undefined) return null;
  const direct = depsOf.get(id) ?? [];
  if (direct.length === 0) return null;
  if (direct.some((d) => (updatedAt.get(d) ?? "") > mine)) return "parent";

  const seen = new Set<string>(direct);
  const queue = [...direct];
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    for (const up of depsOf.get(cur) ?? []) {
      if (seen.has(up)) continue;
      seen.add(up);
      if ((updatedAt.get(up) ?? "") > mine) return "ancestor";
      queue.push(up);
    }
  }
  return null;
}
