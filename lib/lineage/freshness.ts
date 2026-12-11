/**
 * リネージの「最新性」（Foundry の Out-of-date）。純関数・副作用なし。
 *
 * 判定はここ 1 か所だけ。画面は結果を見て色を決めるだけで、自分では判定しない。
 */

/** 直接の入力が自分より後に変わったか、もっと上流だけが新しいか。 */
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

  // 先祖をたどる。定義が循環していても止まるよう、通った所は二度見ない。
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
