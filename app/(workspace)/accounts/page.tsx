import { AccountsView } from "@/components/accounts-view";
import { currentRole, serviceAdmins } from "@/lib/accounts/context";
import { listMembers } from "@/lib/accounts/store";
import { currentSession, isAuthConfigured } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const role = await currentRole();
  const session = await currentSession();
  return (
    <AccountsView
      authConfigured={isAuthConfigured()}
      role={role}
      me={session ? { userId: session.userId, email: session.email, plan: session.plan } : null}
      initial={role === "admin" ? await listMembers() : []}
      serviceAdmins={role === "admin" ? serviceAdmins() : []}
    />
  );
}
