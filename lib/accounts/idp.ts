import type { Group } from "./scope";

/**
 * IdP（Entra ID・Google Workspace など）のグループを、この作業空間の所属に対応づける
 * （純関数・副作用なし）。
 *
 * ## どこから受け取るか ―― **`app_metadata` だけ**
 * Supabase の SAML は、IdP の属性を既定で `user_metadata` に書く。
 * **`user_metadata` は本人が `updateUser` で書き換えられる。**
 * ここを読むと、利用者が自分の部署を名乗って所属を得られる ――
 * 入ってよいかを判定するものを、入る側が書き換えられてはいけない
 * （CLAUDE.md の唯一の例外と同じ話）。
 * 受け取るのは発行元が書く `app_metadata.groups` だけ（`lib/auth/session.ts`）。
 *
 * ## IdP が決めるのは所属まで
 * どの業務データを配るかは、こちらの管理者が決めたままにする。
 * そこまで IdP に委ねると、**向こうの管理者が被災者台帳の範囲を決められる**。
 *
 * ## 対応づけは所属の側に書く
 * 別表を作らず、所属そのものが「IdP での呼ばれ方」を持つ（`Group.idpKeys`）。
 * 1 つの所属に複数書けるのは、Entra ID がグループの id（GUID）を送り、
 * Google Workspace が表示名を送る、というように出どころで形が違うため。
 */

/** 比べる前に揃える。IdP ごとに前後の空白・大小が揺れるので、そこだけ吸収する。 */
function norm(s: string): string {
  return s.trim().toLowerCase();
}

/** IdP に任せている所属（`idpKeys` を 1 つ以上書いてあるもの）の id。 */
export function idpManagedGroupIds(groups: readonly Group[]): string[] {
  return groups.filter((g) => (g.idpKeys ?? []).length > 0).map((g) => g.id);
}

export type IdpMatch = {
  /** 対応づいた所属の id。 */
  groupIds: string[];
  /**
   * IdP から届いたが、どの所属にも対応していない値。
   *
   * **挙げるだけで、勝手に所属を作らない。** 作ると、向こうのグループが増えた瞬間に
   * こちらに空の所属が生える（そして誰も消さない）。
   */
  unmatched: string[];
};

/** IdP から届いたグループ名を、所属の id に読み替える。 */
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

/**
 * その人の所属を、IdP ぶんと手で付けたぶんから組み立てる。
 *
 * **IdP に任せている所属だけを貼り替える。** 全部を置き換えると、
 * 応援職員のように手で足した所属が、次のログインで黙って消える。
 */
export function mergeMemberships(input: {
  /** いまその人に付いている所属。 */
  current: readonly string[];
  /** IdP から読み替えた所属。 */
  fromIdp: readonly string[];
  /** IdP に任せている所属（これ以外は手で決めたものとして残す）。 */
  managed: readonly string[];
}): string[] {
  const managed = new Set(input.managed);
  const kept = input.current.filter((id) => !managed.has(id));
  return [...new Set([...kept, ...input.fromIdp])];
}
