import { currentSession, isAuthConfigured, NotEntitledError } from "@/lib/auth/session";
import { listMembers, putMember, refreshIdentity } from "./store";
import { applyIdpGroups, groupsOf, listGrants, listGroups, listScopes } from "./access-store";
import { decideRole, needsIdentityRefresh, type Role } from "./roles";
import { idpManagedGroupIds, matchIdpGroups } from "./idp";
import { can, type Capability } from "./capabilities";
import {
  canOpen,
  canReadObject,
  effectiveAccess,
  rowGroupsFor,
  type Access,
} from "./scope";
import { loadRegistry } from "@/lib/defs/loader";
import {
  getObjects,
  getObjectsPage,
  countObjects,
  type StoredObject,
} from "@/lib/ontology/store";
import { indexObjects } from "@/lib/ontology/schema";
import { kindLookup, matchesGroups } from "@/lib/ontology/filter";

/**
 * 本サービスの運営者が指名した管理者（環境変数）。
 *
 * **defs にも画面にも置かない。** 入ってよいかを判定するものを、
 * 入る側が書き換えられてはいけない（`FDEMOC_ALLOWED_PLANS` と同じ理由）。
 * 作業空間の管理者からも外せない ―― 外せるなら、運営者が立ち上げた直後に
 * 締め出されうる。代わりに **指名されていることを画面に出す**（隠さない）。
 */
export function serviceAdmins(): string[] {
  return (process.env.FDEMOC_SERVICE_ADMINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * いまの利用者の役割（server 専用）。
 *
 * 判断そのものは `decideRole` / `needsIdentityRefresh`（純関数・テスト済み）にある。
 * ここは IO だけ ―― 名簿に載せる、写しを書き直す、IdP の所属を貼り替える。
 */
export async function currentRole(): Promise<Role> {
  const authConfigured = isAuthConfigured();
  const session = authConfigured ? await currentSession() : null;
  // 単体インストールでは名簿を読みに行かない（表を作る理由が無い）
  const members = authConfigured ? await listMembers() : [];
  const decision = decideRole({
    authConfigured,
    userId: session?.userId ?? null,
    email: session?.email,
    members,
    serviceAdmins: serviceAdmins(),
  });
  if (!session) return decision.role;

  if (decision.enroll) {
    await putMember({
      userId: session.userId,
      email: session.email,
      displayName: session.displayName,
      role: decision.role,
    });
  }

  const known = members.find((m) => m.userId === session.userId);
  const stale = needsIdentityRefresh({
    member: known,
    email: session.email,
    displayName: session.displayName,
    idpGroups: session.idpGroups,
    nowMs: Date.now(),
  });
  // 新しく載せた人も、写しが古い人も、ここで発行元の値に揃える
  if (decision.enroll || stale) {
    await refreshIdentity({
      userId: session.userId,
      email: session.email,
      displayName: session.displayName,
      idpGroups: session.idpGroups,
    });
    // 所属の貼り替えは **届いたときだけ**。未設定（null）で貼り替えると、
    // SSO を入れる前に手で付けた所属が全部剥がれる
    if (session.idpGroups !== null) {
      const groups = await listGroups();
      const { groupIds } = matchIdpGroups(session.idpGroups, groups);
      await applyIdpGroups(session.userId, groupIds, idpManagedGroupIds(groups));
    }
  }
  return decision.role;
}

/**
 * 権限が無ければ止める。
 *
 * 素通りさせて空の結果を返さないこと ―― 「データが無い」と「見せてもらえない」が
 * 区別できず、権限の穴に気づけなくなる（`currentTenant()` と同じ構え）。
 */
export async function requireCapability(cap: Capability): Promise<Role> {
  const role = await currentRole();
  if (!can(role, cap)) {
    throw new NotEntitledError("この操作には管理者の権限が必要です");
  }
  return role;
}

/**
 * いまの利用者が触れる範囲（server 専用）。判断は `effectiveAccess`（純関数）。
 *
 * 単体インストールと管理者は素通し。一般ユーザーは所属と個人への付与の足し算で、
 * **付与が無ければ何も無い**。
 */
export async function currentAccess(): Promise<Access> {
  const role = await currentRole();
  if (role === "admin" || !isAuthConfigured())
    return effectiveAccess({ role: "admin", userId: null, groupIds: [], grants: [], scopes: [] });
  const session = await currentSession();
  const userId = session?.userId ?? null;
  const [groupIds, grants, scopes] = await Promise.all([
    userId ? groupsOf(userId) : Promise.resolve([]),
    listGrants(),
    listScopes(),
  ]);
  return effectiveAccess({ role, userId, groupIds, grants, scopes });
}

/**
 * そのオブジェクト型を読めなければ止める。
 *
 * **空の結果を返さないこと。** 「データが無い」と「見せてもらえない」が区別できないと、
 * 配り忘れにも権限の穴にも気づけない（`currentTenant()`・`requireCapability` と同じ構え）。
 */
export async function requireObject(type: string): Promise<Access> {
  const access = await currentAccess();
  if (!canReadObject(access, type))
    throw new NotEntitledError(`「${type}」を参照する権限がありません`);
  return access;
}

/**
 * 行の関門。読んできた行を、見えてよいものだけに絞る。
 *
 * 比べ方は属性の **宣言された型** で決める（検証ルール・アプリの絞り込みと同じ規則）。
 * ここだけ別の比べ方にすると、画面に出ている件数と見えてよい件数がずれる。
 */
export async function visibleRows<T extends { attrs: Record<string, unknown> }>(
  type: string,
  items: readonly T[],
  access?: Access,
): Promise<T[]> {
  const a = access ?? (await currentAccess());
  const groups = rowGroupsFor(a, type);
  if (!groups) return [...items];
  const def = indexObjects((await loadRegistry()).objects)[type];
  const kindOf = kindLookup(def?.attributes ?? []);
  return items.filter((i) => matchesGroups(i.attrs, groups, kindOf));
}

/**
 * 一覧画面のための「見えてよい行を、先頭から n 件」。**件数は正確に返す。**
 *
 * 素朴に「SQL で 50 件取ってから権限で 30 件落とす」をやると、50 件出すつもりの
 * 画面に 20 件だけ並び、「全 43 件のうち 20 件」と**嘘の件数**が出る。
 * 行の範囲が配られている人には、全行を読んでから絞って切る（正確さを優先）。
 *
 * 行の範囲が無い人（管理者・範囲を絞っていない業務）は SQL 側で切れるので、
 * 全行をメモリに載せない ―― こちらが大多数で、件数が増えて効くのもこちら。
 */
export async function visibleRowsPage(
  type: string,
  limit: number,
  access?: Access,
): Promise<{ rows: StoredObject[]; total: number }> {
  const a = access ?? (await currentAccess());
  if (!rowGroupsFor(a, type)) {
    const [rows, total] = await Promise.all([getObjectsPage(type, limit), countObjects(type)]);
    return { rows, total };
  }
  const all = await visibleRows(type, await getObjects(type), a);
  return { rows: all.slice(0, limit), total: all.length };
}

/**
 * 読める型・読める行だけに絞る（横断検索のように、複数の型をまたいで返す場所で使う）。
 *
 * 型だけ絞って行を絞らないと、配っていない地区の氏名が検索結果のタイトルとして出る。
 */
export async function filterReadable<T extends { type: string; attrs: Record<string, unknown> }>(
  items: readonly T[],
): Promise<T[]> {
  const access = await currentAccess();
  if (access.objects === "all") return [...items];
  const kept = items.filter((i) => canReadObject(access, i.type));
  const byType = new Map<string, T[]>();
  for (const i of kept) (byType.get(i.type) ?? (byType.set(i.type, []), byType.get(i.type)!)).push(i);
  const out: T[] = [];
  for (const [type, list] of byType) out.push(...(await visibleRows(type, list, access)));
  // 型ごとにまとめた順ではなく、元の並びに戻す（検索の並びは関門の都合で変えない）
  const keep = new Set(out);
  return kept.filter((i) => keep.has(i));
}

/** その画面・経路に入れるか（付与を見る版の `can`）。 */
export async function currentCan(cap: Capability): Promise<boolean> {
  return canOpen(await currentAccess(), cap);
}
