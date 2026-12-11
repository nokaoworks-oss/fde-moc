import { currentSession, isAuthConfigured, NotEntitledError } from "@/lib/auth/session";
import { listMembers, putMember } from "./store";
import { decideRole, type Role } from "./roles";
import { can, type Capability } from "./capabilities";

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
