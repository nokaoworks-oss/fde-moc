import { currentSession, isAuthConfigured, NotEntitledError } from "@/lib/auth/session";
import { listMembers, putMember } from "./store";
import { groupsOf, listGrants, listScopes } from "./access-store";
import { decideRole, type Role } from "./roles";
import { can, type Capability } from "./capabilities";
import {
  canOpen,
  canReadObject,
  effectiveAccess,
  type Access,
} from "./scope";

/**
 * いまの利用者の役割（server 専用）。
 *
 * 判断そのものは `decideRole`（純関数・テスト済み）にある。ここは IO だけ。
 */
export async function currentRole(): Promise<Role> {
  const authConfigured = isAuthConfigured();
  const session = authConfigured ? await currentSession() : null;
  // 単体インストールでは名簿を読みに行かない（表を作る理由が無い）
  const members = authConfigured ? await listMembers() : [];
  const decision = decideRole({
    authConfigured,
    userId: session?.userId ?? null,
    members,
  });
  if (decision.bootstrap && session) {
    await putMember({ userId: session.userId, email: session.email, role: "admin" });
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

/** 読める型だけに絞る（横断検索・一覧のように、複数の型をまたいで返す場所で使う）。 */
export async function filterReadableTypes<T>(
  items: readonly T[],
  typeOf: (item: T) => string,
): Promise<T[]> {
  const access = await currentAccess();
  if (access.objects === "all") return [...items];
  return items.filter((i) => canReadObject(access, typeOf(i)));
}

/** その画面・経路に入れるか（付与を見る版の `can`）。 */
export async function currentCan(cap: Capability): Promise<boolean> {
  return canOpen(await currentAccess(), cap);
}
