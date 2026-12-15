import type { Group } from "./scope";

function norm(s: string): string {
  return s.trim().toLowerCase();
}

export function idpManagedGroupIds(groups: readonly Group[]): string[] {
  return groups.filter((g) => (g.idpKeys ?? []).length > 0).map((g) => g.id);
}

export type IdpMatch = {
  groupIds: string[];
  unmatched: string[];
};

export function matchIdpGroups(
  claims: readonly string[],
  groups: readonly Group[],
): IdpMatch {
  const byKey = new Map<string, string[]>();
  for (const g of groups)
    for (const k of g.idpKeys ?? []) {
      const key = norm(k);
      if (key === "") continue;
      (byKey.get(key) ?? (byKey.set(key, []), byKey.get(key)!)).push(g.id);
    }

  const groupIds = new Set<string>();
  const unmatched: string[] = [];
  for (const raw of claims) {
    const hit = byKey.get(norm(raw));
    if (hit) for (const id of hit) groupIds.add(id);
    else if (raw.trim() !== "" && !unmatched.includes(raw)) unmatched.push(raw);
  }
  return { groupIds: [...groupIds], unmatched };
}

export function mergeMemberships(input: {
  current: readonly string[];
  fromIdp: readonly string[];
  managed: readonly string[];
}): string[] {
  const managed = new Set(input.managed);
  const kept = input.current.filter((id) => !managed.has(id));
  return [...new Set([...kept, ...input.fromIdp])];
}
